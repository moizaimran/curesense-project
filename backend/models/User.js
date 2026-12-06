// =============================================================================
// Backend/models/User.js — authentication + role identity
// =============================================================================
const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    name:     { type: String, required: true, trim: true },
    email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
    role:     { type: String, enum: ["patient", "doctor", "admin"], default: "patient" },

    // patient only — links to their Patient profile
    patient_id: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", default: null },

    // Patients: email verified. Doctors: approved by an admin (email is tracked in email_verified).
    is_verified: { type: Boolean, default: false },

    // ── Credentials & session security ─────────────────────────────────────
    // Sensitive fields are select:false so they never reach API responses by accident.
    // null password_hash = Google-only account.
    password_hash:  { type: String, default: null, select: false },
    email_verified: { type: Boolean, default: false },
    // Embedded in every access token; bumping it invalidates all of the user's tokens.
    token_version:  { type: Number, default: 0 },
    failed_logins:  { type: Number, default: 0, select: false },
    locked_until:   { type: Date, default: null, select: false },
    // Only SHA-256 hashes of the emailed tokens are stored.
    email_verify_token_hash: { type: String, default: null, select: false },
    email_verify_expires:    { type: Date,   default: null, select: false },
    reset_token_hash:        { type: String, default: null, select: false },
    reset_expires:           { type: Date,   default: null, select: false },

    // Google OAuth — set when account is created or linked via Google Sign-In
    google_id: { type: String, default: null },

    // Expo push notification token — registered by the mobile app after login
    expo_push_token: { type: String, default: null },

    // Profile photo for admins (doctors keep theirs on DoctorProfile, patients on Patient)
    photo_url: { type: String, default: "" },

    // Notification preferences (Settings page). Security emails — verification,
    // password reset, account approval — are always sent and aren't listed here.
    notification_prefs: {
      email: {
        appointment_updates: { type: Boolean, default: true }, // confirmed / rejected / new case
        payment_updates:     { type: Boolean, default: true }, // receipts, verification, refunds
        messages:            { type: Boolean, default: true }, // new message on a case
      },
    },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } }
);

// Auto-delete patient accounts whose email is still unverified after 24 hours.
// Doctors are excluded: they stay unverified until an admin reviews their PMDC, which can take longer.
UserSchema.index(
  { created_at: 1 },
  {
    name: "unverified_patient_ttl",
    expireAfterSeconds: 86400,
    partialFilterExpression: { is_verified: false, role: "patient" },
  }
);

UserSchema.index({ email_verify_token_hash: 1 }, { sparse: true });
UserSchema.index({ reset_token_hash: 1 },        { sparse: true });

module.exports = mongoose.model("User", UserSchema);
