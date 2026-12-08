// =============================================================================
// Backend/models/ImageUpload.js — Standalone medical image / document uploads
//
// Can be linked to an appointment (chat), a session/report (post_session), or standalone.
// =============================================================================
const mongoose = require("mongoose");

const ImageUploadSchema = new mongoose.Schema(
  {
    user_id:           { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    upload_type:       { type: String, enum: ["pdf", "xray", "ct_mri"], required: true },
    original_filename: { type: String, default: "" },
    mime_type:         { type: String, default: "" },
    // storage_url: primary file asset (X-ray image, PDF, or CT/MRI thumbnail montage)
    storage_url:       { type: String, default: "" },
    // CT/MRI only — both assets share the same document _id as the link between them
    zip_url:           { type: String, default: "" },  // original ZIP (storage reference)
    canvas_url:        { type: String, default: "" },  // 4-slice inference montage (storage reference)
    status:            { type: String, enum: ["processing", "complete", "error", "unavailable"], default: "processing" },
    model_used:        { type: String, default: "" },
    // Mixed: PDF returns { summary, key_findings, recommendations },
    //        X-ray returns { summary, findings, flagged_abnormal, impression },
    //        CT/MRI returns the same as X-ray. Mixed stores any shape without stripping.
    analysis_result:   { type: mongoose.Schema.Types.Mixed, default: null },
    flagged_abnormal:  { type: Boolean, default: false },
    error_message:     { type: String, default: "" },
    deleted_at:        { type: Date, default: null, index: true },
    // Doctors the patient explicitly shared this scan with (one entry per appointment).
    // Only an entry with revoked_at null grants access.
    shared_with: {
      type: [{
        _id:            false,
        appointment_id: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment", required: true },
        doctor_id:      { type: mongoose.Schema.Types.ObjectId, ref: "DoctorProfile", required: true },
        message_id:     { type: mongoose.Schema.Types.ObjectId, default: null },
        shared_at:      { type: Date, default: Date.now },
        revoked_at:     { type: Date, default: null },
      }],
      default: [],
    },
    // Generated analysis-report PDF cached in S3 ("s3:<key>")
    pdf_report:        { type: String, default: null, select: false },

    // ── Origin tracking ───────────────────────────────────────────────────────
    // "standalone"   → uploaded from the scan/images tab directly
    // "chat"         → sent as a message in a doctor-patient appointment thread
    // "post_session" → uploaded after an interview session for clinical correlation
    source: {
      type: String,
      enum: ["standalone", "chat", "post_session"],
      default: "standalone",
    },

    // Set when source is "chat"
    appointment_id: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment", default: null },

    // Set when source is "post_session" — used for the clinical correlation LLM call
    session_id: { type: mongoose.Schema.Types.ObjectId, ref: "Session", default: null },
    report_id:  { type: mongoose.Schema.Types.ObjectId, ref: "Report",  default: null },

    // Future: result of the LLM call that correlates image findings with the
    // clinical session report (post_session flow only)
    clinical_correlation: { type: mongoose.Schema.Types.Mixed, default: null },

    // ── Patient-supplied metadata ─────────────────────────────────────────────
    // Date the scan was actually taken (may be historical — different from createdAt)
    scan_date:        { type: Date, default: null },
    // Free-text notes from patient: implants, pacemakers, prior surgeries, etc.
    clinical_context: { type: String, default: "" },

    // ── Quality / analysis metadata ───────────────────────────────────────────
    // Warning populated when image quality may affect results (dark, overexposed, wrong type)
    quality_warning:  { type: String, default: "" },
    // SHA-256 fingerprint of first 50 KB of base64 — used to detect duplicate uploads
    scan_fingerprint: { type: String, default: "", index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ImageUpload", ImageUploadSchema);
