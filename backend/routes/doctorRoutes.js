// =============================================================================
// Backend/routes/doctorRoutes.js
//
// IMPORTANT: static segments (/register, /me/*, /admin/*) MUST come before
// parameterised segments (/:id, /:id/availability) so Express matches them
// correctly — a route defined later with /:id would eat "me" or "admin" first.
// =============================================================================
const express = require("express");
const router  = express.Router();
const {
  register,
  searchDoctors,
  getSpecialties,
  getMyProfile,
  updateMyProfile,
  updateMyPhoto,
  removeMyPhoto,
  getDoctorById,
  getDoctorAvailableDates,
  getDoctorAvailability,
  updateMyAvailability,
  adminListDoctors,
  adminVerifyDoctor,
  getDashboardSummary,
  extractCnic,
  verifySelfie,
  verifyPmdc,
  resendVerification,
} = require("../controllers/doctorController");
const { getDoctorReviews }           = require("../controllers/reviewController");
const { doctorPatientsTreated, doctorCaseOverview } = require("../controllers/statsController");
const { protect, authorize }         = require("../middleware/auth");
const { authLimiter, emailLimiter }  = require("../middleware/rateLimiter");
const { validateObjectId, validateDateQuery } = require("../middleware/validate");

// ── Public ────────────────────────────────────────────────────────────────────
// Doctor registration is rate-limited the same as patient login/register
router.post("/register", authLimiter, register);
router.get("/",          searchDoctors);
router.get("/specialties", getSpecialties);   // public; must stay above "/:id"

// ── CNIC extraction via GPT-4o Vision (doctor during registration) ───────────
router.post("/verify-cnic",   authLimiter, extractCnic);
// ── Selfie face comparison vs CNIC via AWS Rekognition ───────────────────────
router.post("/verify-selfie", authLimiter, verifySelfie);
// ── Resend email verification link ───────────────────────────────────────────
router.post("/resend-verification",   authLimiter, emailLimiter, resendVerification);
// ── PMDC lookup + fuzzy match (call after /verify-cnic) ──────────────────────
router.post("/verify-pmdc",  authLimiter, verifyPmdc);

// ── Doctor-only (own profile / availability) — must come before /:id ─────────
router.get("/me/profile",        protect, authorize("doctor"), getMyProfile);
router.patch("/me/profile",      protect, authorize("doctor"), updateMyProfile);
router.put("/me/photo",          protect, authorize("doctor"), updateMyPhoto);
router.delete("/me/photo",       protect, authorize("doctor"), removeMyPhoto);
router.patch("/me/availability", protect, authorize("doctor"), updateMyAvailability);

// ── Admin-only — must come before /:id ────────────────────────────────────────
router.get("/admin/all",          protect, authorize("admin"), adminListDoctors);
router.patch("/admin/:id/verify", protect, authorize("admin"), validateObjectId("id"), adminVerifyDoctor);

// ── Parameterised — must come last ────────────────────────────────────────────
// NEW: list of dates the doctor has made available (for the patient-side
// "pick a date" buttons). Must come before /:id/availability since it's
// a more specific path.
router.get("/:id/availability/dates", protect,                              validateObjectId("id"), getDoctorAvailableDates);
router.get("/:id/availability",       protect,                              validateObjectId("id"), validateDateQuery("date"), getDoctorAvailability);
// Public list of patient reviews for a verified doctor
router.get("/:id/reviews",            validateObjectId("id"), getDoctorReviews);
router.get("/:id/stats/treated",      protect, authorize("doctor", "admin"), validateObjectId("id"), doctorPatientsTreated);
router.get("/:id/stats/overview",     protect, authorize("doctor", "admin"), validateObjectId("id"), doctorCaseOverview);
router.get("/:id/dashboard-summary",  protect, authorize("doctor", "admin"), validateObjectId("id"), getDashboardSummary);
router.get("/:id",                    protect,                              validateObjectId("id"), getDoctorById);

module.exports = router;
