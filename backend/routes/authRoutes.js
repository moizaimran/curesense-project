// =============================================================================
// Backend/routes/authRoutes.js
// =============================================================================
const express  = require("express");
const router   = express.Router();
const {
  register, login, refresh, logout,
  resendVerification,
  googleAuth,
  forgotPassword, changePassword,
  createStaff, assignPatient,
  getMe, updateMe,
  getNotificationPrefs, updateNotificationPrefs,
  listStaff, getSettings, updateSettings,
  registerPushToken, clearPushToken,
  setMyPhoto, removeMyPhoto,
} = require("../controllers/authController");
const { protect, authorize } = require("../middleware/auth");
const { authLimiter, emailLimiter, refreshLimiter } = require("../middleware/rateLimiter");

// ── Registration + email verification ────────────────────────────────────────
// The emailed link itself is handled by routes/authPages.js (/auth/verify-email).
router.post("/register",            authLimiter, register);
router.post("/resend-verification", authLimiter, emailLimiter, resendVerification);

// ── Sessions ──────────────────────────────────────────────────────────────────
router.post("/login",   authLimiter, login);
router.post("/google",  authLimiter, googleAuth);
router.post("/refresh", refreshLimiter, refresh);
router.post("/logout",  refreshLimiter, logout);

// ── Forgot password ───────────────────────────────────────────────────────────
// The emailed reset link is handled by routes/authPages.js (/auth/reset-password).
router.post("/forgot-password", authLimiter, emailLimiter, forgotPassword);

// ── Current user — any authenticated role ─────────────────────────────────────
router.get("/me",           protect, getMe);
router.patch("/me",         protect, updateMe);
router.get("/me/notifications",   protect, getNotificationPrefs);
router.patch("/me/notifications", protect, updateNotificationPrefs);
router.patch("/push-token", protect, registerPushToken);
router.delete("/push-token", protect, clearPushToken);
// Profile photo for any role (base64 JSON body; see services/photoService.js)
router.put("/me/photo",    protect, setMyPhoto);
router.delete("/me/photo", protect, removeMyPhoto);
// Change password (Settings) — signs out other devices, returns a new session
router.post("/me/password", authLimiter, protect, changePassword);

// ── Admin-only ────────────────────────────────────────────────────────────────
router.post("/staff",     protect, authorize("admin"), createStaff);
router.get("/staff",      protect, authorize("admin"), listStaff);
router.post("/assign",    protect, authorize("admin"), assignPatient);
router.get("/settings",   protect, authorize("admin"), getSettings);
router.patch("/settings", protect, authorize("admin"), updateSettings);

module.exports = router;
