const crypto       = require("crypto");
const storage      = require("./storageService");
const { AppError } = require("../utils/errors");
const { canAccessPatient } = require("../middleware/auth");
const ImageUpload  = require("../models/ImageUpload");
const axios        = require("axios");
const logger       = require("../utils/logger");

const AI_SERVICE_URL      = process.env.AI_SERVICE_URL       || "";
const MEDGEMMA_URL        = process.env.MEDGEMMA_SERVICE_URL  || "";
const OLLAMA_URL          = process.env.OLLAMA_URL            || "";
const OLLAMA_MODEL        = process.env.OLLAMA_MODEL          || "medgemma2";
const RETRY_DELAYS_MS     = [1000, 2000, 4000];
const VALID_TYPES         = new Set(["pdf", "xray", "ct_mri"]);
const MAX_BASE64_BYTES    = { pdf: 55_000_000, xray: 55_000_000, ct_mri: 200_000_000 };
const ANALYSIS_TIMEOUT_MS = 12 * 60 * 1000;

// ── Ollama prompts (same logic as EC2 Flask medgemma_app.py) ──────────────────

const _XRAY_PROMPT_BASE = `You are a radiologist assistant.

If this image is NOT a medical X-ray or radiograph (e.g. it is a photo of a person, food, scenery, a screenshot, or any non-medical subject), your entire response must be exactly:
{"not_medical": true, "message": "This does not appear to be a medical image. Please upload a valid X-ray, CT scan, or MRI."}

If it IS a valid X-ray or radiograph, respond with ONLY a valid JSON object. Begin your response with { and end with }. No preamble, no explanation outside the JSON.

{
  "summary":          "<2-3 sentence plain-language description of what you see>",
  "findings":         ["<finding 1>", "<finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<overall radiological impression>"
}
Set flagged_abnormal to true ONLY if you see clearly pathological findings (e.g. consolidation, effusion, mass, fracture). Set it to false for a normal or unremarkable X-ray.`;

function _buildXrayPrompt(patientAge, clinicalContext) {
  let prompt = _XRAY_PROMPT_BASE;
  const extras = [];
  if (patientAge != null) extras.push(`Patient age: ${patientAge} years.`);
  if (clinicalContext)    extras.push(`Clinical context: ${clinicalContext}`);
  if (extras.length)      prompt += "\n\nAdditional context:\n" + extras.join("\n");
  return prompt;
}

const _CT_MRI_PROMPT_BASE = `You are a radiologist assistant analyzing a medical scan image.

If this image is NOT a CT or MRI scan, your entire response must be exactly:
{"not_medical": true, "message": "This does not appear to be a medical scan. Please upload a valid CT or MRI."}

If it IS a valid CT or MRI scan, respond with ONLY a valid JSON object. Begin your response with { and end with }.

{
  "summary":          "<2-3 sentence plain-language description>",
  "findings":         ["<finding 1>", "<finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<overall radiological impression>"
}
Set flagged_abnormal to true ONLY if you see clearly pathological findings.`;

function _buildCtMriPrompt(patientAge, clinicalContext) {
  let prompt = _CT_MRI_PROMPT_BASE;
  const extras = [];
  if (patientAge != null) extras.push(`Patient age: ${patientAge} years.`);
  if (clinicalContext)    extras.push(`Clinical context: ${clinicalContext}`);
  if (extras.length)      prompt += "\n\nAdditional context:\n" + extras.join("\n");
  return prompt;
}

function _parseOllamaText(text) {
  const start = text.indexOf("{");
  const end   = text.lastIndexOf("}") + 1;
  if (start !== -1 && end > 0) {
    try { return JSON.parse(text.slice(start, end)); } catch (_) {}
  }
  return { summary: text.trim(), findings: [], flagged_abnormal: false, impression: "" };
}

async function _analyzeWithOllama(imageBase64, uploadType, log, { patientAge = null, clinicalContext = "" } = {}) {
  const prompt = uploadType === "xray"
    ? _buildXrayPrompt(patientAge, clinicalContext)
    : _buildCtMriPrompt(patientAge, clinicalContext);

  try {
    const resp = await axios.post(
      `${OLLAMA_URL}/api/generate`,
      { model: OLLAMA_MODEL, prompt, images: [imageBase64], stream: false },
      { timeout: 180_000, validateStatus: () => true }
    );

    log.debug({ http_status: resp.status }, "Ollama response");

    if (resp.status !== 200) {
      const msg = resp.data?.error || `Ollama returned HTTP ${resp.status}`;
      log.error({ http_status: resp.status }, "Ollama error");
      return { status: "error", model_used: OLLAMA_MODEL, analysis_result: null, error_message: msg };
    }

    const text   = resp.data?.response || "";
    const result = _parseOllamaText(text);

    if (result.not_medical) {
      return { status: "error", model_used: OLLAMA_MODEL, analysis_result: null, error_message: result.message || "Not a medical image." };
    }

    return { status: "complete", model_used: OLLAMA_MODEL, analysis_result: result, error_message: "" };
  } catch (err) {
    log.warn({ err: err?.message }, "Ollama network error");
    return { status: "error", model_used: OLLAMA_MODEL, analysis_result: null, error_message: "Ollama service unreachable. Is it running?" };
  }
}

// ── Duplicate detection fingerprint ──────────────────────────────────────────
// Hash first 50 KB of base64 (not decoded bytes — faster, still unique enough)
function _computeFingerprint(base64) {
  return crypto.createHash("sha256").update(base64.slice(0, 65536)).digest("hex");
}

// ── Patient age lookup ────────────────────────────────────────────────────────
async function _getPatientAge(userId) {
  try {
    const Patient = require("../models/Patient");
    const patient = await Patient.findOne({ user_id: userId }).select("date_of_birth").lean();
    if (!patient?.date_of_birth) return null;
    return Math.floor((Date.now() - new Date(patient.date_of_birth)) / (365.25 * 24 * 60 * 60 * 1000));
  } catch (_) { return null; }
}

// ── File-type detection via magic bytes ──────────────────────────────────────

function _detectFileType(base64) {
  const buf = Buffer.from(base64.slice(0, 300), "base64");

  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "pdf";
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF)                     return "image";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return "image";
  if (buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) return "zip";
  if (buf.length >= 132 &&
      buf[128] === 0x44 && buf[129] === 0x49 && buf[130] === 0x43 && buf[131] === 0x4D)
    return "dicom";

  return "unknown";
}

const _TYPE_RULES = {
  pdf:    { allowed: new Set(["pdf"]),                    hint: "That looks like an image or scan — please use the X-ray or CT / MRI option instead." },
  xray:   { allowed: new Set(["image", "dicom"]),         hint: "That looks like a PDF — please use the PDF / Report option instead." },
  ct_mri: { allowed: new Set(["zip", "dicom", "image"]), hint: "That looks like a PDF — please use the PDF / Report option instead." },
};

// ── Upload ────────────────────────────────────────────────────────────────────

async function uploadImage(body, user) {
  const { file_base64, upload_type, original_filename, mime_type, scan_date, clinical_context } = body;

  if (!file_base64) throw new AppError("file_base64 is required", 400);
  if (!VALID_TYPES.has(upload_type))
    throw new AppError("upload_type must be pdf, xray, or ct_mri", 400);

  const limitBytes = MAX_BASE64_BYTES[upload_type] ?? 55_000_000;
  if (file_base64.length > limitBytes)
    throw new AppError(upload_type === "ct_mri" ? "File too large (max ~150 MB for CT/MRI)" : "File too large (max ~40 MB)", 413);

  const detectedType = _detectFileType(file_base64);
  const rule         = _TYPE_RULES[upload_type];
  if (detectedType !== "unknown" && !rule.allowed.has(detectedType))
    throw new AppError(rule.hint, 422);

  const fingerprint = _computeFingerprint(file_base64);

  const patientAge = await _getPatientAge(user._id); // #15

  const record = await ImageUpload.create({
    user_id:           user._id,
    upload_type,
    original_filename: original_filename || "",
    mime_type:         mime_type         || "",
    status:            "processing",
    scan_fingerprint:  fingerprint,
    scan_date:         scan_date ? new Date(scan_date) : null,  // #14
    clinical_context:  (clinical_context || "").slice(0, 500),  // #16
  });

  _processInBackground(record._id, file_base64, upload_type, mime_type, original_filename || "upload", { patientAge, clinicalContext: clinical_context || "" });

  setTimeout(async () => {
    try {
      await ImageUpload.findOneAndUpdate(
        { _id: record._id, status: "processing" },
        { status: "error", error_message: "Analysis timed out. Please try again." }
      );
    } catch (_) {}
  }, ANALYSIS_TIMEOUT_MS).unref();

  return { id: record._id, status: "processing" };
}

// ── Paging ────────────────────────────────────────────────────────────────────
// Lists are newest first. `limit` (1–50, default 20) sets the page size and
// `before` (the id of the last record the client already has) fetches the next
// page. Without `before` the first page is returned, so older clients still work.

const PAGE_DEFAULT = 20;
const PAGE_MAX = 50;

async function pageQuery(filter, { limit, before } = {}) {
  const n = Number.parseInt(limit, 10);
  const size = Number.isFinite(n) ? Math.min(Math.max(n, 1), PAGE_MAX) : PAGE_DEFAULT;
  if (before === undefined || before === null || before === "") return { filter, size };
  if (typeof before !== "string" || !/^[a-f0-9]{24}$/i.test(before)) throw new AppError("before must be a scan id", 400);

  const anchor = await ImageUpload.findOne({ ...filter, _id: before }).select("createdAt").lean();
  if (!anchor) throw new AppError("before must be a scan id from this list", 400);
  const older = { $or: [
    { createdAt: { $lt: anchor.createdAt } },
    { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
  ] };
  return { filter: { $and: [filter, older] }, size };
}

// ── List (patient's own) ──────────────────────────────────────────────────────

async function listImages(userId, query = {}) {
  const { filter, size } = await pageQuery({ user_id: userId, deleted_at: null }, query);
  const records = await ImageUpload
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(size)
    .select("-storage_url -__v");
  return records.map(_formatRecord);
}

// ── List (doctor/admin view of a patient) ─────────────────────────────────────

async function listPatientImages(patientId, user, query = {}) {
  const Patient = require("../models/Patient");
  const { doctorProfileIdOf, doctorScanFilter } = require("./scanAccessService");

  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);

  const patient = await Patient.findById(patientId).select("user_id");
  if (!patient) throw new AppError("Patient not found", 404);
  const patientUser = await require("../models/User").findOne({ patient_id: patientId }).select("_id").lean();
  const patientUserId = patientUser?._id || patient.user_id;

  // Doctors only see scans from their own consultations or shared with them
  const filter = user.role === "admin"
    ? { user_id: patientUserId, deleted_at: null }
    : await doctorScanFilter(await doctorProfileIdOf(user), patientId, patientUserId);

  const page = await pageQuery(filter, query);
  const records = await ImageUpload
    .find(page.filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(page.size)
    .select("-storage_url -zip_url -canvas_url -shared_with -__v");
  return records.map(_formatRecord);
}

async function getImageStatus(id, userId) {
  const record = await ImageUpload.findOne({ _id: id, user_id: userId, deleted_at: null });
  if (!record) throw new AppError("Upload not found", 404);
  return _formatRecord(record);
}

// ── Soft delete ───────────────────────────────────────────────────────────────

async function deleteImage(id, userId) {
  const record = await ImageUpload.findOne({ _id: id, user_id: userId, deleted_at: null });
  if (!record) throw new AppError("Upload not found", 404);

  const now = new Date();
  await ImageUpload.findByIdAndUpdate(record._id, { deleted_at: now });

  // #13 — auto-revoke all active shares so the doctor's attachment link dies too
  const activeShares = (record.shared_with || []).filter((s) => !s.revoked_at);
  if (activeShares.length > 0) {
    await ImageUpload.updateOne(
      { _id: record._id },
      { $set: { "shared_with.$[s].revoked_at": now } },
      { arrayFilters: [{ "s.revoked_at": null }] }
    );
    const Appointment = require("../models/Appointment");
    for (const share of activeShares) {
      if (share.message_id) {
        await Appointment.updateOne(
          { _id: share.appointment_id, "queries._id": share.message_id },
          { $set: { "queries.$.revoked_at": now, "queries.$.attachment_url": null, "queries.$.ai_analysis": null, "queries.$.attachment_status": null } }
        ).catch(() => {});
      }
    }
  }

  return { success: true };
}

// ── Private: format record for API responses ──────────────────────────────────

const AI_DISCLAIMER = "AI analysis is for informational purposes only. It does not replace professional medical diagnosis. Always consult a qualified doctor to interpret these findings.";

function _formatRecord(r) {
  return {
    id:                   r._id,
    // Only present for the owner's own listings (doctor listings exclude shared_with)
    ...(r.shared_with ? { shared_with: require("./messagingService").activeShares(r) } : {}),
    status:               r.status,
    upload_type:          r.upload_type,
    original_filename:    r.original_filename,
    model_used:           r.model_used,
    analysis_result:      r.analysis_result,
    // #1 — AI disclaimer shown whenever analysis is present
    ...(r.analysis_result ? { ai_disclaimer: AI_DISCLAIMER } : {}),
    flagged_abnormal:     r.flagged_abnormal,
    // #10 — quality warning when image was too dark, overexposed, or the wrong type
    ...(r.quality_warning ? { quality_warning: r.quality_warning } : {}),
    error_message:        r.error_message,
    source:               r.source,
    // #14 — when the scan was actually taken (may differ from upload date)
    scan_date:            r.scan_date ?? null,
    // Only present for post_session images — null otherwise
    clinical_correlation: r.clinical_correlation ?? null,
    created_at:           r.createdAt,
    updated_at:           r.updatedAt,
  };
}

// ── Storage ───────────────────────────────────────────────────────────────────
// Stores one asset of a scan under scans/<recordId>/ and saves its reference in
// `field`. Storage failures are logged, not thrown: the analysis still runs.
async function _storeAsset(recordId, field, base64, log) {
  try {
    const ref = await storage.putObject(`scans/${recordId}`, Buffer.from(base64, "base64"));
    await ImageUpload.findByIdAndUpdate(recordId, { [field]: ref });
    return ref;
  } catch (err) {
    log.warn({ err: err?.message, field }, "Scan file upload failed — continuing without file storage");
    return null;
  }
}

// CT/MRI analysis returns a 4-slice montage and a thumbnail; store both and drop
// the base64 from the result so it isn't saved in MongoDB.
async function _storeCtImages(recordId, result, log) {
  const canvasB64 = result.analysis_result?.canvas_b64;
  if (canvasB64) {
    delete result.analysis_result.canvas_b64;
    await _storeAsset(recordId, "canvas_url", canvasB64, log);
  }
  const thumbB64 = result.analysis_result?.thumbnail_b64;
  if (thumbB64) {
    delete result.analysis_result.thumbnail_b64;
    await _storeAsset(recordId, "storage_url", thumbB64, log);
  }
}

// ── Private: background processing ───────────────────────────────────────────

async function _processInBackground(recordId, fileBase64, uploadType, mimeType, filename, { patientAge = null, clinicalContext = "" } = {}) {
  const log = logger.child({ record_id: recordId.toString(), upload_type: uploadType });
  log.info({ filename }, "Starting image analysis");
  try {
    await _storeAsset(recordId, uploadType === "ct_mri" ? "zip_url" : "storage_url", fileBase64, log);

    let result;
    if (uploadType === "pdf") {
      result = await _analyzePdf(fileBase64, filename, log);
    } else {
      result = await _analyzeMedgemma(fileBase64, uploadType, log, { patientAge, clinicalContext });
    }

    if (uploadType === "ct_mri" && result.status === "complete") {
      await _storeCtImages(recordId, result, log);
    }

    // #6 — warn when CT/MRI was uploaded as a plain image (not ZIP/DICOM)
    let qualityWarning = result.analysis_result?.quality_warning || "";
    if (!qualityWarning && uploadType === "ct_mri") {
      const detected = _detectFileType(fileBase64);
      if (detected === "image") {
        qualityWarning = "This looks like a single image, not a DICOM series. For best results, re-upload your CT or MRI as a ZIP file of DICOM images from your hospital.";
      }
    }

    const saved = await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      {
        $set: {
          status:           result.status,
          model_used:       result.model_used,
          analysis_result:  result.analysis_result,
          flagged_abnormal: result.analysis_result?.flagged_abnormal ?? false,
          error_message:    result.error_message || "",
          quality_warning:  qualityWarning,
        },
      },
      { new: true }
    );
    if (saved) {
      log.info({ status: saved.status }, "Analysis result saved");
      // #2 — notify patient if scan flagged abnormal
      if (saved.flagged_abnormal) {
        _notifyPatientAbnormal(saved.user_id, saved._id, log);
      }
    } else {
      log.warn("Save skipped — status was no longer 'processing' (likely timed out)");
    }
  } catch (err) {
    // #20 — distinguish corrupt file errors from infrastructure errors
    const isCorrupt = /base64|decode|image|invalid|format/i.test(err?.message || "");
    const userMsg = isCorrupt
      ? "The file could not be read. It may be corrupt or in an unsupported format. Please try uploading again."
      : "An unexpected error occurred. Please try again.";
    log.error({ err: err?.message }, "Unexpected error in image analysis background job");
    await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      { status: "error", error_message: userMsg }
    );
  }
}

async function _notifyPatientAbnormal(userId, scanId, log) {
  try {
    const { notifyUser } = require("./notificationService");
    await notifyUser(userId, {
      title: "⚠️ Scan flagged for review",
      body:  "AI analysis of your recent scan detected findings that may need attention. Please consult your doctor.",
      data:  { scan_id: String(scanId) },
    });
  } catch (err) {
    log.warn({ err: err?.message }, "Patient abnormal notification failed (non-fatal)");
  }
}

async function _analyzePdf(pdfBase64, filename, log) {
  if (!AI_SERVICE_URL) {
    return { status: "unavailable", model_used: "gpt", analysis_result: null, error_message: "AI service URL not configured." };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await axios.post(
        `${AI_SERVICE_URL}/images/analyze-pdf`,
        { pdf_base64: pdfBase64, filename },
        { timeout: 120_000, validateStatus: () => true }
      );
      log.debug({ http_status: resp.status, attempt: attempt + 1 }, "PDF analysis response");
      if (resp.status === 200) {
        return { status: "complete", model_used: resp.data.model_used || "gpt", analysis_result: resp.data, error_message: "" };
      }
      const msg = resp.data?.error || `Analysis failed (HTTP ${resp.status})`;
      log.error({ http_status: resp.status }, "PDF analysis error from Flask");
      return { status: "error", model_used: "gpt", analysis_result: null, error_message: msg };
    } catch (err) {
      log.warn({ err: err?.message, attempt: attempt + 1 }, "PDF analysis network error");
      if (attempt < 2) await _delay(RETRY_DELAYS_MS[attempt]);
    }
  }
  return { status: "error", model_used: "gpt", analysis_result: null, error_message: "PDF analysis service unreachable after 3 attempts." };
}

async function _analyzeMedgemma(imageBase64, uploadType, log, { patientAge = null, clinicalContext = "" } = {}) {
  // Local Ollama takes priority when configured (dev/testing mode)
  if (OLLAMA_URL) {
    return _analyzeWithOllama(imageBase64, uploadType, log, { patientAge, clinicalContext });
  }

  if (!MEDGEMMA_URL) {
    return { status: "unavailable", model_used: "medgemma", analysis_result: null, error_message: "MedGemma service is not currently available. Please try again later." };
  }
  const endpoint = uploadType === "xray" ? "/analyze/xray" : "/analyze/ct-mri";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await axios.post(
        `${MEDGEMMA_URL}${endpoint}`,
        {
          image_base64:     imageBase64,
          modality:         uploadType === "ct_mri" ? "ct" : undefined,
          patient_age:      patientAge   ?? undefined,  // #15
          clinical_context: clinicalContext || undefined, // #16
        },
        { timeout: 360_000, validateStatus: () => true }
      );
      log.debug({ http_status: resp.status, attempt: attempt + 1 }, "MedGemma response");
      if (resp.status === 200) {
        return { status: "complete", model_used: "medgemma-1.5-4b", analysis_result: resp.data, error_message: "" };
      }
      const msg = resp.data?.detail || resp.data?.error || `Analysis failed (HTTP ${resp.status})`;
      log.error({ http_status: resp.status }, "MedGemma returned an error");
      return { status: "error", model_used: "medgemma", analysis_result: null, error_message: msg };
    } catch (err) {
      log.warn({ err: err?.message, attempt: attempt + 1 }, "MedGemma network error");
      if (attempt < 2) await _delay(RETRY_DELAYS_MS[attempt]);
    }
  }
  return { status: "unavailable", model_used: "medgemma", analysis_result: null, error_message: "MedGemma service is temporarily unavailable. Please try again later." };
}

const _delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Post-session image: upload after interview + clinical correlation ─────────
//
// Patient uploads a radiology/CT/MRI/PDF scan after completing an interview.
// Flow:
//   1. Validate session belongs to patient + is completed + has a linked Report
//   2. Create ImageUpload record (source: "post_session", session_id, report_id)
//   3. Background: S3 storage + MedGemma + correlation LLM call
//   4. Store clinical_correlation on the ImageUpload record
//   5. Notify the assigned doctor

/**
 * Validate session ownership, start ImageUpload record, fire background job.
 * Accepts the same body shape as uploadImage plus session_id.
 */
async function uploadForSession(body, user) {
  const { file_base64, upload_type, original_filename, mime_type, session_id, scan_date, clinical_context } = body;

  if (!file_base64)   throw new AppError("file_base64 is required", 400);
  if (!session_id)    throw new AppError("session_id is required", 400);
  if (!VALID_TYPES.has(upload_type))
    throw new AppError("upload_type must be pdf, xray, or ct_mri", 400);

  const limitBytes = MAX_BASE64_BYTES[upload_type] ?? 55_000_000;
  if (file_base64.length > limitBytes)
    throw new AppError(upload_type === "ct_mri" ? "File too large (max ~150 MB for CT/MRI)" : "File too large (max ~40 MB)", 413);

  const detectedType = _detectFileType(file_base64);
  const rule         = _TYPE_RULES[upload_type];
  if (detectedType !== "unknown" && !rule.allowed.has(detectedType))
    throw new AppError(rule.hint, 422);

  const fingerprint = _computeFingerprint(file_base64);

  // Lazy require to avoid circular deps
  const Session = require("../models/Session");
  const Report  = require("../models/Report");
  const Patient = require("../models/Patient");

  // Session must belong to this patient
  const patient = await Patient.findOne({ user_id: user._id }).select("_id");
  if (!patient) throw new AppError("Patient profile not found", 404);

  const session = await Session.findOne({ _id: session_id, patient_id: patient._id }).select("_id is_deleted status");
  if (!session || session.is_deleted) throw new AppError("Session not found", 404);
  if (session.status !== "completed")
    throw new AppError("Scans can only be uploaded for completed sessions", 422);

  const report = await Report.findOne({ session_id, is_deleted: { $ne: true } }).select("_id disease_ranking doctor_report patient_summary interpreted_diagnoses");
  if (!report) throw new AppError("No report found for this session — complete the interview first", 404);

  const patientAge = await _getPatientAge(user._id); // #15

  const record = await ImageUpload.create({
    user_id:           user._id,
    upload_type,
    original_filename: original_filename || "",
    mime_type:         mime_type         || "",
    status:            "processing",
    source:            "post_session",
    session_id,
    report_id:         report._id,
    scan_fingerprint:  fingerprint,
    scan_date:         scan_date ? new Date(scan_date) : null,  // #14
    clinical_context:  (clinical_context || "").slice(0, 500),  // #16
  });

  _runSessionImageBackground({
    recordId:   record._id,
    fileBase64: file_base64,
    uploadType: upload_type,
    mimeType:   mime_type,
    filename:   original_filename || "scan",
    reportId:   report._id,
    reportData: {
      disease_ranking:       report.disease_ranking,
      complaint_summary:     report.doctor_report?.patientComplaintSummary || "",
      rag_summary:           report.doctor_report?.ragSummary              || "",
      interpreted_diagnoses: report.interpreted_diagnoses,
    },
    patientId:       patient._id,
    patientAge,                                   // #15
    clinicalContext: clinical_context || "",      // #16
  });

  // Same analysis timeout guard as standalone uploads
  setTimeout(async () => {
    try {
      await ImageUpload.findOneAndUpdate(
        { _id: record._id, status: "processing" },
        { status: "error", error_message: "Analysis timed out. Please try again." }
      );
    } catch (_) {}
  }, ANALYSIS_TIMEOUT_MS).unref();

  return { id: record._id, status: "processing" };
}

async function _runSessionImageBackground({
  recordId, fileBase64, uploadType, mimeType, filename, reportId, reportData, patientId,
  patientAge = null, clinicalContext = "",
}) {
  const log = logger.child({ record_id: recordId.toString(), source: "post_session", upload_type: uploadType });

  try {
    // 1. Store the original file
    await _storeAsset(recordId, uploadType === "ct_mri" ? "zip_url" : "storage_url", fileBase64, log);

    // 2. AI analysis
    let result;
    if (uploadType === "pdf") {
      result = await _analyzePdf(fileBase64, filename, log);
    } else {
      result = await _analyzeMedgemma(fileBase64, uploadType, log, { patientAge, clinicalContext }); // #15 #16
    }

    if (uploadType === "ct_mri" && result.status === "complete") {
      await _storeCtImages(recordId, result, log);
    }

    // #6 — type mismatch warning for CT/MRI uploaded as plain image
    let qualityWarning = result.analysis_result?.quality_warning || "";
    if (!qualityWarning && uploadType === "ct_mri") {
      const detected = _detectFileType(fileBase64);
      if (detected === "image") {
        qualityWarning = "This looks like a single image, not a DICOM series. For best results, re-upload your CT or MRI as a ZIP file of DICOM images from your hospital.";
      }
    }

    // 3. Save analysis result
    const saved = await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      { $set: {
        status:           result.status,
        model_used:       result.model_used,
        analysis_result:  result.analysis_result,
        flagged_abnormal: result.analysis_result?.flagged_abnormal ?? false,
        error_message:    result.error_message || "",
        quality_warning:  qualityWarning,
      }},
      { new: true }
    );

    // #2 — notify patient when scan flagged abnormal
    if (saved?.flagged_abnormal) {
      _notifyPatientAbnormal(saved.user_id, saved._id, log);
    }

    // 4. Clinical correlation LLM call — only if analysis succeeded
    if (result.status === "complete" && result.analysis_result && AI_SERVICE_URL) {
      const correlation = await _correlateWithReport(result.analysis_result, reportData, log);
      if (correlation) {
        await ImageUpload.findByIdAndUpdate(recordId, { clinical_correlation: correlation });
        log.info("Clinical correlation saved");
      }
    }

    // 5. Notify the doctor of the consultation this report was booked with (if approved)
    try {
      const Appointment   = require("../models/Appointment");
      const Report        = require("../models/Report");
      const DoctorProfile = require("../models/DoctorProfile");
      const { notifyUser } = require("./notificationService");

      const report = await Report.findById(reportId).select("appointment_id").lean();
      const appointment = await Appointment.findOne({
        $or: [{ report_id: reportId }, ...(report?.appointment_id ? [{ _id: report.appointment_id }] : [])],
        status: { $in: ["confirmed", "completed"] },
      }).select("doctor_id").lean();
      if (appointment) {
        const profile = await DoctorProfile.findById(appointment.doctor_id).select("user_id");
        if (profile?.user_id) {
          const isAbnormal = result.analysis_result?.flagged_abnormal ?? false;
          await notifyUser(profile.user_id, {
            // #17 — urgent prefix for abnormal scans so doctor sees it immediately
            title: isAbnormal ? "⚠️ URGENT: Abnormal scan findings" : "Patient uploaded a scan",
            body:  result.status === "complete"
              ? (isAbnormal ? "AI detected potentially abnormal findings — review required." : "AI analysis + clinical correlation ready to review")
              : "Scan received — AI analysis unavailable",
            data: { appointment_id: String(appointment._id), report_id: reportId.toString(), flagged_abnormal: isAbnormal },
          });
        }
      }
    } catch (err) {
      log.warn({ err: err?.message }, "Doctor notification failed (non-fatal)");
    }

    log.info({ analysis_status: result.status }, "Session scan processing complete");
  } catch (err) {
    log.error({ err: err?.message }, "Unexpected error in session scan background job");
    await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      { status: "error", error_message: "Analysis failed. Please try again." }
    ).catch(() => {});
  }
}

/**
 * Call Flask endpoint to correlate image analysis with clinical report data.
 * Returns the correlation object/string, or null if the endpoint is unavailable.
 */
async function _correlateWithReport(imageAnalysis, reportData, log) {
  try {
    const resp = await axios.post(
      `${AI_SERVICE_URL}/images/correlate-with-report`,
      { image_analysis: imageAnalysis, clinical_summary: reportData },
      { timeout: 120_000, validateStatus: () => true }
    );
    if (resp.status === 200) {
      log.info("Clinical correlation call succeeded");
      return resp.data?.correlation ?? resp.data ?? null;
    }
    log.warn({ http_status: resp.status }, "Correlation endpoint returned non-200 — skipping");
    return null;
  } catch (err) {
    log.warn({ err: err?.message }, "Correlation endpoint unreachable — skipping (non-fatal)");
    return null;
  }
}

// ── Chat image: create record + fire background analysis ──────────────────────
//
// Called by addQuery when the patient sends a medical image in the chat thread.
// Returns the ImageUpload record synchronously so addQuery can embed its _id in
// the query message before responding. The heavy work (S3 storage + MedGemma)
// runs in the background and updates both the ImageUpload record and the
// appointment query message when done.

/**
 * Detect JPEG / PNG / PDF from first magic bytes.
 * Returns "jpeg" | "png" | "pdf" | "unknown"
 */
function _detectChatFileType(base64) {
  const buf = Buffer.from(base64.slice(0, 20), "base64");
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF)                     return "jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return "png";
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "pdf";
  return "unknown";
}

/**
 * Create an ImageUpload record for a chat-sourced image.
 * Determines upload_type automatically from magic bytes.
 * Throws AppError for unsupported file types.
 */
async function createChatImageRecord({ userId, appointmentId, fileBase64, mimeType, filename }) {
  if (!fileBase64) throw new AppError("file_base64 is required", 400);
  const detected = _detectChatFileType(fileBase64);
  if (detected === "unknown")
    throw new AppError("Only JPEG, PNG, and PDF files can be sent in chat", 422);

  const uploadType = detected === "pdf" ? "pdf" : "xray";

  const approxBytes = (fileBase64.length * 3) / 4;
  const limitBytes  = MAX_BASE64_BYTES[uploadType] ?? 55_000_000;
  if (approxBytes > limitBytes)
    throw new AppError("File too large (max ~40 MB)", 413);

  return ImageUpload.create({
    user_id:           userId,
    upload_type:       uploadType,
    original_filename: filename || "",
    mime_type:         mimeType || "",
    status:            "processing",
    source:            "chat",
    appointment_id:    appointmentId,
  });
}

/**
 * Fire-and-forget: store the file in S3, run MedGemma / PDF analysis, then
 * update the ImageUpload record and the appointment query message in place.
 * Also pushes a push notification to the doctor when the result is ready.
 *
 * @param {object} opts
 * @param {mongoose.Types.ObjectId} opts.recordId
 * @param {string}  opts.fileBase64
 * @param {string}  opts.uploadType  "xray" | "pdf"
 * @param {string}  opts.mimeType
 * @param {string}  opts.filename
 * @param {mongoose.Types.ObjectId} opts.appointmentId
 * @param {mongoose.Types.ObjectId} opts.queryMessageId
 * @param {mongoose.Types.ObjectId} opts.doctorProfileId  — DoctorProfile._id
 */
function startChatImageBackground(opts) {
  _runChatImageBackground(opts).catch(() => {});
}

async function _runChatImageBackground({
  recordId, fileBase64, uploadType, mimeType, filename,
  appointmentId, queryMessageId, doctorProfileId, sender = "patient",
}) {
  const log = logger.child({ record_id: recordId.toString(), source: "chat", upload_type: uploadType });

  // Lazy requires to avoid circular deps at module load time
  const Appointment          = require("../models/Appointment");
  const DoctorProfile        = require("../models/DoctorProfile");
  const { notifyUser }       = require("./notificationService");
  const live = () => require("./messagingService").publishMessageUpdate(appointmentId, queryMessageId).catch(() => {});

  try {
    // 1. Store the file
    const fileRef = await _storeAsset(recordId, "storage_url", fileBase64, log);

    // 2. Show it in the chat as soon as it's stored, so the doctor can see the
    //    image while the analysis is still running
    if (fileRef) {
      await Appointment.updateOne(
        { _id: appointmentId, "queries._id": queryMessageId },
        { $set: { "queries.$.attachment_url": fileRef } }
      );
      await live();
    }

    // 3. Run AI analysis
    const result = uploadType === "pdf"
      ? await _analyzePdf(fileBase64, filename, log)
      : await _analyzeMedgemma(fileBase64, "xray", log);

    // 4. Persist analysis to ImageUpload
    const finalImageStatus = result.status === "complete" ? "complete" : result.status;
    await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      { $set: {
        status:           finalImageStatus,
        model_used:       result.model_used,
        analysis_result:  result.analysis_result,
        flagged_abnormal: result.analysis_result?.flagged_abnormal ?? false,
        error_message:    result.error_message || "",
      }}
    );

    // 5. Update query message with analysis result
    const attachmentStatus = result.status === "complete" ? "analyzed" : "failed";
    await Appointment.updateOne(
      { _id: appointmentId, "queries._id": queryMessageId },
      { $set: {
        "queries.$.ai_analysis":       result.analysis_result,
        "queries.$.attachment_status": attachmentStatus,
      }}
    );
    await live();

    // 6. Notify the doctor about an image the patient sent
    if (doctorProfileId && sender === "patient") {
      const profile = await DoctorProfile.findById(doctorProfileId).select("user_id");
      if (profile?.user_id) {
        await notifyUser(profile.user_id, {
          title: "Patient sent a medical image",
          body:  attachmentStatus === "analyzed"
            ? "AI analysis is ready to review"
            : "Image received — AI analysis unavailable",
          data: { appointment_id: appointmentId.toString() },
        });
      }
    }

    log.info({ attachmentStatus }, "Chat image analysis complete");
  } catch (err) {
    log.error({ err: err?.message }, "Unexpected error in chat image background job");

    await ImageUpload.findOneAndUpdate(
      { _id: recordId, status: "processing" },
      { status: "error", error_message: "Analysis failed. Please try again." }
    ).catch(() => {});

    await Appointment.updateOne(
      { _id: appointmentId, "queries._id": queryMessageId },
      { $set: { "queries.$.attachment_status": "failed" } }
    ).catch(() => {});
    await live();
  }
}

// ── Retry a failed analysis ───────────────────────────────────────────────────
// Fetches the original file from S3 and re-runs analysis.
// Only allowed when status is "error" or "unavailable".

async function retryAnalysis(id, userId) {
  const record = await ImageUpload.findOne({ _id: id, user_id: userId, deleted_at: null });
  if (!record) throw new AppError("Upload not found", 404);
  if (!["error", "unavailable"].includes(record.status))
    throw new AppError("Only failed or unavailable scans can be retried", 409);

  const fileRef = record.upload_type === "ct_mri" ? (record.zip_url || record.storage_url) : record.storage_url;
  if (!storage.isRef(fileRef))
    throw new AppError("Original file is no longer available. Please upload the scan again.", 422);

  const fileBuffer = await storage.getObjectBuffer(fileRef);
  if (!fileBuffer) throw new AppError("Could not retrieve original file from storage. Please upload again.", 422);

  const fileBase64 = fileBuffer.toString("base64");

  await ImageUpload.findByIdAndUpdate(id, { status: "processing", error_message: "" });

  _processInBackground(id, fileBase64, record.upload_type, record.mime_type, record.original_filename || "scan", {
    patientAge:      await _getPatientAge(userId),
    clinicalContext: record.clinical_context || "",
  });

  setTimeout(async () => {
    try {
      await ImageUpload.findOneAndUpdate(
        { _id: id, status: "processing" },
        { status: "error", error_message: "Analysis timed out. Please try again." }
      );
    } catch (_) {}
  }, ANALYSIS_TIMEOUT_MS).unref();

  return { id, status: "processing" };
}

module.exports = {
  uploadImage, listImages, listPatientImages, getImageStatus, deleteImage,
  uploadForSession,
  retryAnalysis,
  createChatImageRecord, startChatImageBackground,
};
