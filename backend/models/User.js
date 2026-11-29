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

    // Email verification
    is_verified: { type: Boolean, default: false },

    // Firebase Authentication UID — set during Phase 3 migration and on every new registration
    provider_uid: { type: String, default: null },

    // Google OAuth — set when account is created or linked via Google Sign-In
    google_id: { type: String, default: null },

    // Expo push notification token — registered by the mobile app after login
    expo_push_token: { type: String, default: null },

    // Profile photo for admins (doctors keep theirs on DoctorProfile, patients on Patient)
    photo_url: { type: String, default: "" },

    // Firebase "tokens valid after" time of the last password change we sent an
    // alert email for — stops the same change from being announced twice.
    password_alert_for: { type: Date, default: null },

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

// password field and bcrypt hooks removed — Firebase Authentication now holds credentials

module.exports = mongoose.model("User", UserSchema);
