// =============================================================================
// Backend/models/DischargeSummary.js
//
// One document per completed appointment. Generated asynchronously when a
// doctor marks an appointment complete. Visible to both doctor and patient.
// =============================================================================
const mongoose = require("mongoose");

const DischargeSummarySchema = new mongoose.Schema(
  {
    appointment_id: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      "Appointment",
      required: true,
      index:    true,
    },
    session_id: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     "Session",
      default: null,
      index:   true,
    },
    patient_id: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      "Patient",
      required: true,
      index:    true,
    },
    doctor_id: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      "DoctorProfile",
      required: true,
      index:    true,
    },

    generated_at: { type: Date, default: Date.now },

    // LLM-generated or fallback plain-text discharge summary (2-4 sentences)
    summary: { type: String, default: "", trim: true },

    // Snapshot of the inputs used to generate the summary (audit trail)
    source_snapshot: {
      session_name:              { type: String, default: "" },
      patient_complaint_summary: { type: String, default: "" },
      prescription_items:        { type: mongoose.Schema.Types.Mixed, default: [] },
      doctor_feedback:           { type: mongoose.Schema.Types.Mixed, default: null },
    },

    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("DischargeSummary", DischargeSummarySchema);
