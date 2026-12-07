const bcrypt  = require("bcryptjs");
const { OAuth2Client } = require("google-auth-library");

const { AppError }            = require("../utils/errors");
const { isStrongPassword, WEAK_PASSWORD_MESSAGE, validateEmail } = require("../utils/validation");
const emailService            = require("./emailService");
const tokenService            = require("./tokenService");
const logger                  = require("../utils/logger");
const { uploadProfilePhoto }  = require("./photoService");
const storage                 = require("./storageService");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");

// ── Password hashing ──────────────────────────────────────────────────────────

const BCRYPT_ROUNDS = process.env.NODE_ENV === "test" ? 4 : 12;
// Compared against when the email doesn't exist, so a missing account takes as
// long to reject as a wrong password (no timing hint about which emails exist).
const DUMMY_HASH    = bcrypt.hashSync("curesense-timing-equaliser", BCRYPT_ROUNDS);

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES      = 15;
const VERIFY_TTL_MS     = 24 * 60 * 60 * 1000;
const RESET_TTL_MS      = 30 * 60 * 1000;

const INVALID_CREDENTIALS = "Invalid email or password";
const RESET_SENT          = "If an account with that email exists, a reset link has been sent.";
const VERIFY_SENT         = "If that account still needs verifying, a new link has been sent to the email address.";

function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Rejects non-strings outright — objects like { "$ne": null } never reach a query.
function cleanEmail(email) {
  if (typeof email !== "string" || !email.trim()) throw new AppError("email is required", 400);
  const normalized = email.toLowerCase().trim();
  if (!validateEmail(normalized)) throw new AppError("Invalid email format", 400);
  return normalized;
}

function requireStrongPassword(password) {
  if (!isStrongPassword(password)) throw new AppError(WEAK_PASSWORD_MESSAGE, 400);
}

// Links in emails open small pages served by this backend (routes/authPages.js),
// so they work from a phone as well as a desktop browser.
function authPageUrl(page, rawToken) {
  const base = (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, "");
  const url  = `${base}/auth/${page}?token=${rawToken}`;
  // ngrok free-tier shows a browser interstitial; this param bypasses it (ignored on real domains)
  return base.includes("ngrok") ? `${url}&ngrok-skip-browser-warning=1` : url;
}

// ── Email verification ────────────────────────────────────────────────────────

async function sendVerificationEmail(user) {
  const raw = tokenService.randomToken();
  await User.updateOne({ _id: user._id }, {
    $set: {
      email_verify_token_hash: tokenService.hashToken(raw),
      email_verify_expires:    new Date(Date.now() + VERIFY_TTL_MS),
    },
  });
  await emailService.sendVerificationLinkEmail(user.email, authPageUrl("verify-email", raw));
}

// Single use: the matching token is cleared in the same update that verifies.
async function verifyEmailToken(raw) {
  if (!tokenService.isTokenFormat(raw)) throw new AppError("This verification link is invalid or has expired.", 400);
  const user = await User.findOneAndUpdate(
    { email_verify_token_hash: tokenService.hashToken(raw), email_verify_expires: { $gt: new Date() } },
    { $set: { email_verified: true, email_verify_token_hash: null, email_verify_expires: null } },
    { new: true },
  );
  if (!user) throw new AppError("This verification link is invalid or has expired.", 400);
  // For patients is_verified means "email verified" (and stops the 24-hour cleanup)
  if (user.role === "patient" && !user.is_verified) {
    await User.updateOne({ _id: user._id }, { $set: { is_verified: true } });
  }
  return { role: user.role };
}

// Same response whether or not the account exists, to avoid revealing registered emails.
async function resendVerification(email) {
  const normalized = cleanEmail(email);
  const user = await User.findOne({ email: normalized });
  if (user && !user.email_verified) {
    try {
      await sendVerificationEmail(user);
    } catch (err) {
      logger.error({ err, userId: String(user._id) }, "verification email failed");
    }
  }
  return { message: VERIFY_SENT };
}

// ── Register (patient) ────────────────────────────────────────────────────────

async function registerPatient(body) {
  const { name, email, password, dob, gender, phone,
          current_medications, allergies, medical_conditions } = body;

  if (!name || !email || !password || !dob || !gender)
    throw new AppError("name, email, password, dob and gender are required", 400);
  const normalized = cleanEmail(email);
  requireStrongPassword(password);

  const existing = await User.findOne({ email: normalized });
  if (existing?.is_verified || existing?.email_verified || (existing && existing.role !== "patient"))
    throw new AppError("Email already registered", 409);

  // An abandoned, never-verified patient sign-up — replace it
  if (existing) {
    await Patient.findByIdAndDelete(existing.patient_id);
    await User.findByIdAndDelete(existing._id);
  }

  const password_hash = await hashPassword(password);
  const patient = await Patient.create({
    name,
    dob,
    gender,
    contact:             { phone: phone || "", email: normalized },
    current_medications: Array.isArray(current_medications) ? current_medications : [],
    allergies:           Array.isArray(allergies)           ? allergies           : [],
    medical_conditions:  Array.isArray(medical_conditions)  ? medical_conditions  : [],
  });

  let user;
  try {
    user = await User.create({
      name, email: normalized, password_hash,
      role:           "patient",
      patient_id:     patient._id,
      is_verified:    false,
      email_verified: false,
    });
  } catch (err) {
    await Patient.findByIdAndDelete(patient._id);
    throw err;
  }

  patient.user_id = user._id;
  await patient.save();

  await sendVerificationEmail(user);

  return { message: "Account created. Please check your email for a verification link.", email: normalized };
}

// ── Doctor approval gate ──────────────────────────────────────────────────────
// A doctor gets no session until an admin approves their PMDC registration.
// middleware/auth.js applies the same rule to every protected request.

async function assertDoctorApproved(user) {
  if (user.role !== "doctor") return;
  const profile = await DoctorProfile.findOne({ user_id: user._id }).select("status").lean();
  if (profile?.status === "verified") return;
  if (profile?.status === "rejected")
    throw new AppError("Your account application was not approved. Please contact support for more information.", 403, "ACCOUNT_REJECTED");
  throw new AppError("Your account is pending admin verification of your PMDC registration. You will receive an email once approved.", 403, "PENDING_APPROVAL");
}

// ── Login / refresh / logout ──────────────────────────────────────────────────

// Counts a failed password; the 5th failure locks the account for 15 minutes.
async function recordFailedLogin(userId) {
  const user = await User.findByIdAndUpdate(userId, { $inc: { failed_logins: 1 } }, { new: true })
    .select("+failed_logins");
  if (user && user.failed_logins >= MAX_FAILED_LOGINS) {
    await User.updateOne({ _id: userId }, {
      $set: { failed_logins: 0, locked_until: new Date(Date.now() + LOCK_MINUTES * 60 * 1000) },
    });
  }
}

async function login(body = {}) {
  const { email, password } = body;
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password)
    throw new AppError("Email and password are required", 400);

  const user = await User.findOne({ email: email.toLowerCase().trim() })
    .select("+password_hash +failed_logins +locked_until");

  if (user?.locked_until && user.locked_until > new Date()) {
    const minutes = Math.ceil((user.locked_until - Date.now()) / 60000);
    throw new AppError(`Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, 429, "ACCOUNT_LOCKED");
  }

  const ok = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
  if (!user || !user.password_hash || !ok) {
    if (user) await recordFailedLogin(user._id);
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  if (user.failed_logins || user.locked_until) {
    await User.updateOne({ _id: user._id }, { $set: { failed_logins: 0, locked_until: null } });
  }

  // Checked only after the password is right, so it can't be used to probe emails.
  if (!user.email_verified)
    throw new AppError("Email not verified. Please click the link in your inbox.", 403, "EMAIL_NOT_VERIFIED");
  await assertDoctorApproved(user);

  return { ...(await tokenService.issueSession(user)), user: await getMe(user) };
}

async function refresh(rawRefreshToken) {
  const { user, session } = await tokenService.rotateRefreshToken(rawRefreshToken);
  await assertDoctorApproved(user);
  return { ...session, user: await getMe(user) };
}

async function logout(rawRefreshToken) {
  await tokenService.revokeRefreshToken(rawRefreshToken);
  return { message: "Signed out" };
}

// ── Forgot / reset / change password ──────────────────────────────────────────

async function forgotPassword(email) {
  const normalized = cleanEmail(email);
  const user = await User.findOne({ email: normalized });
  if (user) {
    try {
      const raw = tokenService.randomToken();
      await User.updateOne({ _id: user._id }, {
        $set: { reset_token_hash: tokenService.hashToken(raw), reset_expires: new Date(Date.now() + RESET_TTL_MS) },
      });
      await emailService.sendPasswordResetLinkEmail(normalized, authPageUrl("reset-password", raw));
    } catch (err) {
      logger.error({ err, userId: String(user._id) }, "password reset email failed");
    }
  }
  return { message: RESET_SENT };
}

function pktNow() {
  return new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }) + " (PKT)";
}

// Security alert — best effort; the password change itself already succeeded.
function sendPasswordChangedAlert(user) {
  emailService.sendPasswordChangedEmail(user.email, { name: user.name, when: pktNow() })
    .catch((err) => logger.error({ err, userId: String(user._id) }, "password-changed email failed"));
}

// Single use. Signs the user out everywhere, since someone else may know the old password.
async function resetPassword(raw, newPassword) {
  if (!tokenService.isTokenFormat(raw)) throw new AppError("This reset link is invalid or has expired.", 400);
  requireStrongPassword(newPassword);

  const password_hash = await hashPassword(newPassword);
  const user = await User.findOneAndUpdate(
    { reset_token_hash: tokenService.hashToken(raw), reset_expires: { $gt: new Date() } },
    {
      // Opening the emailed link proves the user owns the address
      $set: { password_hash, email_verified: true, reset_token_hash: null, reset_expires: null, failed_logins: 0, locked_until: null },
      $inc: { token_version: 1 },
    },
    { new: true },
  );
  if (!user) throw new AppError("This reset link is invalid or has expired.", 400);
  if (user.role === "patient" && !user.is_verified) {
    await User.updateOne({ _id: user._id }, { $set: { is_verified: true } });
  }

  await tokenService.revokeAllForUser(user._id, "password_change");
  sendPasswordChangedAlert(user);
  return { message: "Your password has been reset. You can now sign in." };
}

// Signs out every other device; returns a new session so this one stays signed in.
async function changePassword(user, body = {}) {
  const { current_password, new_password } = body;
  if (typeof current_password !== "string" || !current_password)
    throw new AppError("Enter your current password.", 400);

  const withHash = await User.findById(user._id).select("+password_hash");
  if (!withHash?.password_hash)
    throw new AppError("You sign in with Google, so there's no CureSense password to change.", 400);
  // 400, not 401 — a wrong current password must not look like an expired session to the client
  if (!(await bcrypt.compare(current_password, withHash.password_hash)))
    throw new AppError("Your current password is incorrect.", 400);
  requireStrongPassword(new_password);
  if (new_password === current_password)
    throw new AppError("Choose a password different from your current one.", 400);

  const updated = await User.findByIdAndUpdate(
    user._id,
    { $set: { password_hash: await hashPassword(new_password) }, $inc: { token_version: 1 } },
    { new: true },
  );
  await tokenService.revokeAllForUser(user._id, "password_change");
  sendPasswordChangedAlert(updated);
  return { message: "Password changed", ...(await tokenService.issueSession(updated)) };
}

// ── Google sign-in ────────────────────────────────────────────────────────────
// createIfMissing: the mobile app creates a patient account for a new Google
// user; the web portals only sign in existing accounts.

async function googleAuth(idToken, { createIfMissing = true } = {}) {
  if (typeof idToken !== "string" || !idToken) throw new AppError("id_token is required", 400);

  const audience = [process.env.GOOGLE_CLIENT_ID_IOS, process.env.GOOGLE_CLIENT_ID_WEB].filter(Boolean);
  if (!audience.length) throw new AppError("Google sign-in is not configured", 503);

  let payload;
  try {
    const ticket = await new OAuth2Client().verifyIdToken({ idToken, audience });
    payload = ticket.getPayload();
  } catch {
    throw new AppError("Invalid Google token", 401);
  }

  const { name, sub: google_id } = payload;
  if (!payload.email || payload.email_verified !== true)
    throw new AppError("Your Google account's email address is not verified", 400);
  const email = payload.email.toLowerCase();

  let user = await User.findOne({ email });

  if (user) {
    if (user.google_id && user.google_id !== google_id)
      throw new AppError("This email is linked to a different Google account", 409);
    const updates = { email_verified: true };
    if (!user.google_id) updates.google_id = google_id;
    if (user.role === "patient") updates.is_verified = true;
    user = await User.findByIdAndUpdate(user._id, { $set: updates }, { new: true });
  } else {
    if (!createIfMissing)
      throw new AppError("No CureSense account is linked to this Google account. Register first, or sign in with your email and password.", 401, "NO_ACCOUNT");

    const patient = await Patient.create({
      name,
      dob:    null,
      gender: null,
      contact: { email, phone: "" },
      current_medications: [],
      allergies:           [],
      medical_conditions:  [],
      profile_complete:    false,
    });

    try {
      user = await User.create({
        name, email, google_id,
        role:           "patient",
        patient_id:     patient._id,
        is_verified:    true,
        email_verified: true,
      });
    } catch (err) {
      await Patient.findByIdAndDelete(patient._id);
      throw err;
    }

    patient.user_id = user._id;
    await patient.save();
  }

  let profile_complete = true;
  if (user.role === "patient" && user.patient_id) {
    const patient = await Patient.findById(user.patient_id).select("dob gender").lean();
    profile_complete = !!(patient?.dob && patient?.gender);
  }

  await assertDoctorApproved(user);
  const me = await getMe(user);
  return { ...(await tokenService.issueSession(user)), user: { ...me, profile_complete } };
}

// ── Staff / admin ─────────────────────────────────────────────────────────────

async function createStaffUser({ name, email, password, role }) {
  if (!name || !email || !password || !role)
    throw new AppError("name, email, password and role are required", 400);
  if (role === "doctor")
    throw new AppError("Doctor accounts cannot be created this way. Doctors must self-register via POST /api/doctors/register so their PMDC number, specialty, and profile are captured correctly.", 400);
  if (role !== "admin")
    throw new AppError("role must be 'admin'", 400);
  const normalized = cleanEmail(email);
  requireStrongPassword(password);
  if (await User.findOne({ email: normalized }))
    throw new AppError("Email already registered", 409);

  const user = await User.create({
    name, email: normalized, role,
    password_hash:  await hashPassword(password),
    is_verified:    true,
    email_verified: true,
  });
  return { user: { id: user._id, name: user.name, email: user.email, role: user.role } };
}

async function assignPatientToDoctor(body) {
  const doctorUserId = body.doctor_user_id || body.doctor_id;
  const { patient_id } = body;

  if (!doctorUserId || !patient_id)
    throw new AppError("doctor_user_id and patient_id are required", 400);

  const doctorUser = await User.findOne({ _id: doctorUserId, role: "doctor" });
  if (!doctorUser) throw new AppError("Doctor user not found", 404);

  const doctorProfile = await DoctorProfile.findOne({ user_id: doctorUserId });
  if (!doctorProfile) throw new AppError("Doctor profile not found — doctor must complete registration first", 404);

  const existing = await PatientDoctorAssignment.findOne({
    doctor_id: doctorProfile._id,
    patient_id,
  });

  if (existing?.status === "active")
    throw new AppError("Patient is already actively assigned to this doctor", 409);

  let assignment;
  if (existing) {
    existing.status       = "active";
    existing.activated_at = existing.activated_at || new Date();
    await existing.save();
    assignment = existing;
  } else {
    assignment = await PatientDoctorAssignment.create({
      doctor_id:    doctorProfile._id,
      patient_id,
      status:       "active",
      activated_at: new Date(),
    });
  }

  return { message: "Patient assigned successfully", assignment };
}

// Current user plus, for doctors, the profile summary the web portal needs after sign-in.
const PRIVATE_USER_FIELDS = [
  "password_hash", "failed_logins", "locked_until", "token_version",
  "email_verify_token_hash", "email_verify_expires", "reset_token_hash", "reset_expires",
];

async function getMe(user) {
  const me = user.toObject();
  for (const field of PRIVATE_USER_FIELDS) delete me[field];
  me.has_password = !!(await User.exists({ _id: user._id, password_hash: { $ne: null } }));
  let doctor_profile = null;
  if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id status specialty profile_photo_url");
    if (profile) doctor_profile = { id: profile._id, status: profile.status, specialty: profile.specialty, photo_url: profile.profile_photo_url || "" };
  }
  return { ...me, id: user._id, doctor_profile, photo_url: await photoUrlFor(user, doctor_profile) };
}

// ── Profile photo (any role) ──────────────────────────────────────────────────
// Where each role's photo lives: doctors → DoctorProfile, patients → Patient,
// admins → User. Doctors and patients store it on the record others see.
async function photoUrlFor(user, doctorProfile) {
  if (user.role === "doctor") return doctorProfile?.photo_url || "";
  if (user.role === "patient" && user.patient_id) {
    const p = await Patient.findById(user.patient_id).select("profile_photo_url").lean();
    return p?.profile_photo_url || "";
  }
  return user.photo_url || "";
}

async function setMyPhoto(user, body = {}) {
  if (user.role === "doctor") {
    const { profile_photo_url } = await require("./doctorService").updateMyPhoto(user._id, body);
    return { photo_url: profile_photo_url };
  }
  if (user.role === "patient") {
    if (!user.patient_id) throw new AppError("Patient record not found", 404);
    const patient = await Patient.findById(user.patient_id).select("profile_photo_url").lean();
    const ref = await uploadProfilePhoto(body.image_base64, {
      folder:   `patients/${user.patient_id}/photo`,
      previous: patient?.profile_photo_url,
    });
    await Patient.updateOne({ _id: user.patient_id }, { $set: { profile_photo_url: ref } });
    return { photo_url: ref };
  }
  const ref = await uploadProfilePhoto(body.image_base64, { folder: `users/${user._id}/photo`, previous: user.photo_url });
  await User.updateOne({ _id: user._id }, { $set: { photo_url: ref } });
  return { photo_url: ref };
}

async function removeMyPhoto(user) {
  if (user.role === "doctor") {
    await require("./doctorService").removeMyPhoto(user._id);
  } else if (user.role === "patient") {
    if (user.patient_id) {
      const before = await Patient.findOneAndUpdate({ _id: user.patient_id }, { $set: { profile_photo_url: "" } }).select("profile_photo_url").lean();
      await storage.deleteObject(before?.profile_photo_url);
    }
  } else {
    await User.updateOne({ _id: user._id }, { $set: { photo_url: "" } });
    await storage.deleteObject(user.photo_url);
  }
  return { photo_url: "" };
}

async function updateUserName(userId, name) {
  if (!name?.trim()) throw new AppError("name is required", 400);
  if (name.trim().length > 100) throw new AppError("name must be at most 100 characters", 400);
  const user = await User.findByIdAndUpdate(userId, { name: name.trim() }, { new: true })
    .select("name email role patient_id google_id expo_push_token created_at updated_at");
  // Patients also carry their name on the Patient record doctors see — keep both in sync
  if (user?.patient_id) {
    const Patient = require("../models/Patient");
    await Patient.updateOne({ _id: user.patient_id }, { $set: { name: user.name } });
  }
  return user;
}

// ── Notification preferences (GET/PATCH /api/auth/me/notifications) ──────────

const NOTIFICATION_KEYS = ["appointment_updates", "payment_updates", "messages"];

function prefsView(user) {
  const email = user.notification_prefs?.email || {};
  return { email: Object.fromEntries(NOTIFICATION_KEYS.map((k) => [k, email[k] !== false])) };
}

async function getNotificationPrefs(userId) {
  const user = await User.findById(userId).select("notification_prefs").lean();
  if (!user) throw new AppError("User not found", 404);
  return prefsView(user);
}

async function updateNotificationPrefs(userId, body) {
  const email = body?.email;
  if (!email || typeof email !== "object") throw new AppError("email preferences are required", 400);
  const update = {};
  for (const [k, v] of Object.entries(email)) {
    if (!NOTIFICATION_KEYS.includes(k)) throw new AppError(`Unknown notification setting: ${k}`, 400);
    if (typeof v !== "boolean") throw new AppError(`${k} must be true or false`, 400);
    update[`notification_prefs.email.${k}`] = v;
  }
  const user = await User.findByIdAndUpdate(userId, { $set: update }, { new: true }).select("notification_prefs").lean();
  return prefsView(user);
}

async function listAdminUsers() {
  const staff = await User.find({ role: "admin" }).select("name email role patient_id google_id expo_push_token created_at updated_at").sort({ created_at: -1 });
  return { total: staff.length, results: staff };
}

async function getSettings() {
  const Settings = require("../models/Settings");
  return Settings.findOneAndUpdate(
    { _key: "singleton" },
    { $setOnInsert: { _key: "singleton" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function updateSettings(body) {
  const Settings = require("../models/Settings");
  const allowed = [
    "systemName", "supportEmail", "supportPhone",
    "aiConfidence", "aiDiagnosis", "imageAnalysis",
    "sessionTimeout", "twoFactorAuth",
    "doctorApprovalEmails", "patientRegistrationEmails", "systemAlerts",
  ];
  const update = {};
  for (const key of allowed) {
    if (body[key] !== undefined) update[key] = body[key];
  }
  return Settings.findOneAndUpdate(
    { _key: "singleton" },
    { $set: update },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function registerPushToken(userId, token) {
  if (!token || typeof token !== "string") throw new AppError("expo_push_token is required", 400);
  if (token.length > 500) throw new AppError("Invalid Expo push token", 400);
  if (!token.startsWith("ExponentPushToken[") && !token.startsWith("ExpoExpoPushToken["))
    throw new AppError("Invalid Expo push token format", 400);
  // A phone belongs to whoever signed in on it last: take the token off any
  // other account so that account's notifications stop reaching this phone.
  await User.updateMany({ expo_push_token: token, _id: { $ne: userId } }, { $set: { expo_push_token: null } });
  await User.findByIdAndUpdate(userId, { expo_push_token: token });
  return { message: "Push token registered" };
}

// Sign-out on a phone: stop sending this account's notifications to it.
// Only clears the token if it is still this phone's one.
async function clearPushToken(userId, token) {
  const filter = { _id: userId };
  if (typeof token === "string" && token) filter.expo_push_token = token;
  await User.updateOne(filter, { $set: { expo_push_token: null } });
  return { message: "Push token removed" };
}

module.exports = {
  setMyPhoto,
  removeMyPhoto,
  getMe,
  registerPatient,
  login,
  refresh,
  logout,
  sendVerificationEmail,
  verifyEmailToken,
  resendVerification,
  forgotPassword,
  resetPassword,
  changePassword,
  googleAuth,
  createStaffUser,
  assignPatientToDoctor,
  updateUserName,
  getNotificationPrefs,
  updateNotificationPrefs,
  listAdminUsers,
  getSettings,
  updateSettings,
  registerPushToken,
  clearPushToken,
};
