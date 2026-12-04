// =============================================================================
// Backend/middleware/auth.js
// =============================================================================
const mongoose          = require("mongoose");
const asyncHandler      = require("../utils/asyncHandler");
const User              = require("../models/User");
const DoctorProfile     = require("../models/DoctorProfile");
const { verifyAccessToken } = require("../services/tokenService");

// Resolves an access token to its user, applying every session rule:
// valid signature/expiry, user still exists, token_version unchanged (password
// change / sign-out everywhere), and doctors must be approved.
// Returns { user, payload } or { status, body } describing the refusal.
// Shared by the HTTP middleware and the Socket.io handshake.
async function authenticateAccessToken(token) {
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return { status: 401, body: { error: "Invalid or expired token" } };
  }
  if (typeof payload.sub !== "string" || !mongoose.isValidObjectId(payload.sub)) {
    return { status: 401, body: { error: "Invalid or expired token" } };
  }

  const user = await User.findById(payload.sub);
  // A token_version mismatch means the password changed or the user signed out everywhere.
  if (!user || user.token_version !== payload.tv) {
    return { status: 401, body: { error: "Your session has expired. Please sign in again." } };
  }

  // Unapproved (pending/rejected) doctors get no API access, even with a token
  if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("status").lean();
    if (profile?.status !== "verified") {
      return {
        status: 403,
        body: { error: "Your doctor account is not approved yet.", code: profile?.status === "rejected" ? "ACCOUNT_REJECTED" : "PENDING_APPROVAL" },
      };
    }
  }
  return { user, payload };
}

// Verify our access token (JWT) and attach req.user.
// Tokens are only issued to email-verified users (see authService.login).
const protect = asyncHandler(async (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Not authorized — token missing" });
  }
  const result = await authenticateAccessToken(auth.slice(7));
  if (!result.user) return res.status(result.status).json(result.body);
  req.user = result.user;
  return next();
});

// Role gate — call after protect
const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ error: `Role '${req.user.role}' is not authorized for this action` });
  }
  next();
};

// Returns true if the current user may read/write the given patient's data.
//   admin  → always yes
//   patient → only their own patient_id
//   doctor  → only patients where a PatientDoctorAssignment with status:"active"
//              exists for this doctor-patient pair
//
// IMPORTANT: This is ASYNC. Every caller must await it.
const canAccessPatient = async (user, patientId) => {
  if (!patientId) return false;
  const pid = patientId.toString();

  if (user.role === "admin")   return true;
  if (user.role === "patient") return user.patient_id?.toString() === pid;

  if (user.role === "doctor") {
    const DoctorProfile           = require("../models/DoctorProfile");
    const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");

    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id");
    if (!profile) return false;

    const assignment = await PatientDoctorAssignment.findOne({
      doctor_id:  profile._id,
      patient_id: patientId,
      status:     "active",
    });
    return !!assignment;
  }

  return false;
};

module.exports = { protect, authorize, canAccessPatient, authenticateAccessToken };
