// =============================================================================
// Backend/models/RefreshToken.js — one row per issued refresh token
//
// Only the SHA-256 hash of the token is stored. Every refresh rotates the token
// and keeps the same `family`, so reuse of an old token can revoke the whole
// chain (a sign it was stolen).
// =============================================================================
const mongoose = require("mongoose");

const RefreshTokenSchema = new mongoose.Schema(
  {
    token_hash:    { type: String, required: true, unique: true },
    user_id:       { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    family:        { type: String, required: true, index: true },
    expires_at:    { type: Date, required: true },
    revoked_at:    { type: Date, default: null },
    revoke_reason: { type: String, enum: ["rotated", "logout", "reuse", "password_change", null], default: null },
  },
  { timestamps: { createdAt: "created_at", updatedAt: false } }
);

// MongoDB deletes expired tokens automatically.
RefreshTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("RefreshToken", RefreshTokenSchema);
