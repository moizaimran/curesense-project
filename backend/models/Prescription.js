// =============================================================================
// Backend/models/Prescription.js — prescriptions issued by a doctor
//
// One prescription per appointment, versioned: editing issues a new version and
// marks the previous one superseded, so what a patient was given is never
// silently changed. Doctor and patient details are frozen at issue time
// (snapshot) so the document stays exactly as issued if profiles change later.
// =============================================================================
const mongoose = require("mongoose");

const ItemSchema = new mongoose.Schema(
  {
    medicine:     { type: String, required: true, trim: true, maxlength: 100 },
    strength:     { type: String, default: "", trim: true, maxlength: 40 },  // e.g. "500 mg"
    form:         { type: String, default: "", trim: true, maxlength: 30 },  // e.g. "Tablet"
    dose:         { type: String, default: "", trim: true, maxlength: 30 },  // e.g. "1+0+1"
    timing:       { type: String, enum: ["", "after_meal", "before_meal", "with_meal", "empty_stomach", "bedtime", "as_needed"], default: "" },
    duration:     { type: String, default: "", trim: true, maxlength: 30 },  // e.g. "5 days"
    instructions: { type: String, default: "", trim: true, maxlength: 200 },
  },
  { _id: false }
);

const PrescriptionSchema = new mongoose.Schema(
  {
    appointment_id: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment", required: true, index: true },
    patient_id:     { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctor_id:      { type: mongoose.Schema.Types.ObjectId, ref: "DoctorProfile", required: true, index: true },
    issued_by:      { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    rx_number: { type: String, required: true },          // same for every version of this prescription
    version:   { type: Number, required: true, min: 1 },
    status:    { type: String, enum: ["active", "superseded"], default: "active" },

    // When true, the doctor explicitly confirmed no medication is needed.
    // items is empty and the prescription PDF is suppressed.
    no_prescription: { type: Boolean, default: false },

    diagnosis:      { type: String, default: "", trim: true, maxlength: 300 },
    items:          { type: [ItemSchema], default: [] },
    advice:         { type: String, default: "", trim: true, maxlength: 2000 },
    tests:          { type: [String], default: [] },
    follow_up_date: { type: Date, default: null },
    issued_at:      { type: Date, default: Date.now },

    snapshot: {
      doctor: {
        name: String, degrees: String, specialty: String, pmdc_number: String,
        clinic: String, address: String, phone: String,
      },
      patient: { name: String, age: Number, gender: String },
    },

    // Generated PDF cached in S3 ("s3:<key>")
    pdf_file: { type: String, default: null, select: false },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } }
);

PrescriptionSchema.index({ rx_number: 1, version: 1 }, { unique: true });
// At most one active version per appointment
PrescriptionSchema.index({ appointment_id: 1 }, { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_per_appointment" });

module.exports = mongoose.model("Prescription", PrescriptionSchema);
