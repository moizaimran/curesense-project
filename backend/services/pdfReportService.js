// =============================================================================
// Backend/services/pdfReportService.js — downloadable PDF reports
//
// Access follows the same rules as viewing the report or scan. A PDF is rendered
// once, stored privately in S3 and reused; the S3 key carries TEMPLATE_VERSION,
// so changing a template means bumping it and old PDFs re-render on next request.
// The caller gets a 1-hour signed link, never the file through our server.
// =============================================================================
const sharp = require("sharp");
const { AppError }         = require("../utils/errors");
const { canAccessPatient } = require("../middleware/auth");
const storage              = require("./storageService");
const { renderPdf }        = require("./pdfService");
const reportService        = require("./reportService");
const { shortId }          = require("./reportPdf/layout");
const { buildSessionReportHtml } = require("./reportPdf/sessionReport");
const { buildImageReportHtml }   = require("./reportPdf/imageReport");
const logger        = require("../utils/logger");
const Report        = require("../models/Report");
const ImageUpload   = require("../models/ImageUpload");
const Patient       = require("../models/Patient");
const User          = require("../models/User");
const Appointment   = require("../models/Appointment");
const DoctorProfile = require("../models/DoctorProfile");

const TEMPLATE_VERSION = 1;
const DISPOSITIONS = new Set(["attachment", "inline"]);
const EMBEDDABLE   = new Set(["image/jpeg", "image/png", "image/webp"]);

function fileDate(date) {
  const d = new Date(date || Date.now());
  return Number.isNaN(d.getTime()) ? "report" : d.toISOString().slice(0, 10);
}

function checkDisposition(disposition = "attachment") {
  if (!DISPOSITIONS.has(disposition)) throw new AppError("disposition must be 'attachment' or 'inline'", 400);
  return disposition;
}

async function render(html, footerText) {
  try {
    return await renderPdf(html, { footerText });
  } catch {
    throw new AppError("PDF generation is temporarily unavailable — please try again shortly", 503);
  }
}

async function store(key, pdf) {
  try {
    return await storage.putObjectAt(key, pdf, { contentType: "application/pdf" });
  } catch {
    throw new AppError("Could not save the PDF — please try again", 502);
  }
}

async function downloadLink(ref, filename, disposition) {
  return {
    url:        await storage.signedUrl(ref, { contentDisposition: `${disposition}; filename="${filename}"` }),
    filename,
    expires_in: storage.URL_TTL_SECONDS,
  };
}

async function consultingDoctorName(appointmentId) {
  if (!appointmentId) return "";
  const appt = await Appointment.findById(appointmentId).select("doctor_id status").lean();
  if (!appt || !["confirmed", "completed"].includes(appt.status)) return "";
  const profile = await DoctorProfile.findById(appt.doctor_id).select("user_id specialty").populate("user_id", "name").lean();
  const name = profile?.user_id?.name;
  if (!name) return "";
  const full = /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
  return profile.specialty ? `${full} (${profile.specialty})` : full;
}

// ── Session report ────────────────────────────────────────────────────────────
// Patients only ever get the patient copy. Doctors and admins get the clinician
// copy by default and may ask for the patient copy to hand over.

async function sessionReportPdf(reportId, user, { version, disposition } = {}) {
  disposition = checkDisposition(disposition);
  if (version !== undefined && version !== "doctor" && version !== "patient")
    throw new AppError("version must be 'doctor' or 'patient'", 400);
  if (user.role === "patient" && version === "doctor")
    throw new AppError("Only the patient copy of this report is available to you", 403);

  const report   = await reportService.loadAccessibleReport(reportId, user);
  const audience = user.role === "patient" || version === "patient" ? "patient" : "doctor";
  const field    = audience === "doctor" ? "pdf_doctor" : "pdf_patient";
  const key      = `reports/${report._id}/${audience}-v${TEMPLATE_VERSION}.pdf`;

  const cached = (await Report.findById(report._id).select(`+${field}`).lean())?.[field];
  let ref = cached === `s3:${key}` ? cached : null;

  if (!ref) {
    const [patient, doctorName, scans] = await Promise.all([
      Patient.findById(report.patient_id).select("name dob gender").lean(),
      consultingDoctorName(report.appointment_id),
      ImageUpload.find({ report_id: report._id, source: "post_session", deleted_at: null })
        .select("upload_type status flagged_abnormal analysis_result createdAt").sort({ createdAt: 1 }).lean(),
    ]);
    const full = report.toObject();
    const html = buildSessionReportHtml({
      report: audience === "doctor" ? full : reportService.toPatientView(full),
      audience, patient, doctorName, scans,
    });
    const pdf = await render(html, `CureSense · ${audience === "doctor" ? "Clinician copy" : "Patient copy"} · Report ${shortId(report._id)}`);
    ref = await store(key, pdf);
    await Report.updateOne({ _id: report._id }, { $set: { [field]: ref } });
  }

  return downloadLink(ref, `CureSense-Report-${fileDate(report.generated_at)}-${audience}.pdf`, disposition);
}

// ── Scan / document analysis ──────────────────────────────────────────────────

// Every patient account carries patient_id (set by every sign-up path)
async function patientIdOf(userId) {
  return (await User.findById(userId).select("patient_id").lean())?.patient_id || null;
}

async function loadAccessibleImage(id, user) {
  const record = await ImageUpload.findOne({ _id: id, deleted_at: null });
  if (!record) throw new AppError("Upload not found", 404);
  if (String(record.user_id) === String(user._id)) return record;

  if (user.role === "doctor" || user.role === "admin") {
    const patientId = await patientIdOf(record.user_id);
    if (patientId && (await canAccessPatient(user, patientId))) return record;

    // A chat image belongs to a consultation the doctor is handling
    if (user.role === "doctor" && record.appointment_id) {
      const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id").lean();
      const handles = profile && (await Appointment.exists({
        _id: record.appointment_id, doctor_id: profile._id, status: { $in: ["confirmed", "completed"] },
      }));
      if (handles) return record;
    }
  }
  // Same answer whether the upload doesn't exist or isn't theirs
  throw new AppError("Upload not found", 404);
}

// The stored image as a data: URI (Chrome renders offline), downscaled to keep PDFs small.
async function embeddedImage(ref, log) {
  if (!storage.isRef(ref)) return null;
  try {
    const buf = await storage.getObjectBuffer(ref);
    if (!EMBEDDABLE.has(storage.sniffContentType(buf))) return null; // e.g. DICOM
    const jpeg = await sharp(buf).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch (err) {
    log.warn({ err: err?.message }, "Could not embed scan image in PDF");
    return null;
  }
}

const IMAGE_FILE_LABEL = { xray: "Xray", ct_mri: "CT-MRI", pdf: "Document" };

async function imageReportPdf(id, user, { disposition } = {}) {
  disposition = checkDisposition(disposition);
  const record = await loadAccessibleImage(id, user);
  if (record.status !== "complete")
    throw new AppError("This analysis isn't finished yet — the PDF will be available once it completes", 409);

  const key = `scans/${record._id}/report-v${TEMPLATE_VERSION}.pdf`;
  const cached = (await ImageUpload.findById(record._id).select("+pdf_report").lean())?.pdf_report;
  let ref = cached === `s3:${key}` ? cached : null;

  if (!ref) {
    const log = logger.child({ record_id: String(record._id) });
    const imageRef = record.upload_type === "ct_mri" ? (record.canvas_url || record.storage_url)
                   : record.upload_type === "xray"   ? record.storage_url
                   : null;
    const [patient, imageDataUri] = await Promise.all([
      patientIdOf(record.user_id).then((pid) => (pid ? Patient.findById(pid).select("name dob gender").lean() : null)),
      embeddedImage(imageRef, log),
    ]);
    const html = buildImageReportHtml({
      record: record.toObject(),
      patient,
      imageDataUri,
      imageCaption: record.upload_type === "ct_mri" ? "Slices analysed by the AI model" : "Image as uploaded",
    });
    const pdf = await render(html, `CureSense · AI analysis · ${shortId(record._id)}`);
    ref = await store(key, pdf);
    await ImageUpload.updateOne({ _id: record._id }, { $set: { pdf_report: ref } });
  }

  return downloadLink(ref, `CureSense-${IMAGE_FILE_LABEL[record.upload_type] || "Scan"}-Analysis-${fileDate(record.createdAt)}.pdf`, disposition);
}

module.exports = { sessionReportPdf, imageReportPdf, TEMPLATE_VERSION };
