// =============================================================================
// Backend/routes/appointmentRoutes.js
// =============================================================================
const express = require("express");
const router  = express.Router();
const {
  createAppointment,
  getMyAppointments,
  getAppointmentById,
  getDoctorAppointments,
  adminGetAppointments,
  adminReviewAppointment,
  getPatientAppointmentHistory,
  addQuery,
  markQueriesRead,
  submitFeedback,
  uploadTestResult,
  markTestUploadsRead,
  completeAppointment,
  cancelAppointment,
  markCompletedSeen,
  getDischargeSummary,
} = require("../controllers/appointmentController");
const { submitReview, getAppointmentReviews } = require("../controllers/reviewController");
const { payByCard, safepaySession, safepayVerify, adminPaymentDecision } = require("../controllers/paymentController");
const { issuePrescription, getPrescription } = require("../controllers/prescriptionController");
const { protect, authorize }   = require("../middleware/auth");
const { writeLimiter }         = require("../middleware/rateLimiter");
const { validateObjectId }     = require("../middleware/validate");

// ── Patient routes ────────────────────────────────────────────────────────────
// Creating an appointment is write-heavy (triggers admin queue + assignment upsert)
router.post("/",    protect, authorize("patient"), writeLimiter, createAppointment);
// /my must be before /:id so Express doesn't treat "my" as an ObjectId
router.get("/my",   protect, authorize("patient"), getMyAppointments);

// ── Doctor routes ─────────────────────────────────────────────────────────────
router.get("/doctor", protect, authorize("doctor"), getDoctorAppointments);

// ── Admin routes ──────────────────────────────────────────────────────────────
router.get("/admin",              protect, authorize("admin"), adminGetAppointments);
router.patch("/admin/:id/review", protect, authorize("admin"), validateObjectId("id"), adminReviewAppointment);
router.patch("/admin/:id/payment", protect, authorize("admin"), validateObjectId("id"), adminPaymentDecision);

// ── Patient history — patient (own), doctor (active assignment), or admin ─────
router.get("/patient/:id/history", protect, authorize("patient", "doctor", "admin"), validateObjectId("id"), getPatientAppointmentHistory);

// ── Single appointment by ID ──────────────────────────────────────────────────
router.get("/:id", protect, authorize("patient", "doctor", "admin"), validateObjectId("id"), getAppointmentById);

// ── Per-appointment actions ───────────────────────────────────────────────────
// IMPORTANT: static sub-paths before parameterised /:id

// Query thread — rate-limited because each patient query could trigger a doctor notification
router.post("/:id/queries",       protect, authorize("patient", "doctor"), writeLimiter, validateObjectId("id"), addQuery);
router.patch("/:id/queries/read", protect, authorize("patient", "doctor"),               validateObjectId("id"), markQueriesRead);
router.post("/:id/feedback",      protect, authorize("doctor"),                          validateObjectId("id"), submitFeedback);

// Prescription — written by the appointment's doctor (each save is a new version)
router.get("/:id/prescription",  protect, authorize("patient", "doctor", "admin"),             validateObjectId("id"), getPrescription);
router.post("/:id/prescription", protect, authorize("doctor"),                   writeLimiter, validateObjectId("id"), issuePrescription);

// Test result uploads (patient → doctor) — rate-limited, it's an S3 upload
router.post("/:id/test-uploads",       protect, authorize("patient"), writeLimiter, validateObjectId("id"), uploadTestResult);
router.patch("/:id/test-uploads/read", protect, authorize("doctor"),                validateObjectId("id"), markTestUploadsRead);

// Advance payment (patient) — card only (Visa / Mastercard) via the gateway
router.post("/:id/payment/card",    protect, authorize("patient"), writeLimiter, validateObjectId("id"), payByCard);
// Safepay hosted checkout — returns a checkout URL the mobile app opens in a browser
router.post("/:id/payment/safepay",        protect, authorize("patient"), writeLimiter, validateObjectId("id"), safepaySession);
router.get( "/:id/payment/safepay/status", protect, authorize("patient"),              validateObjectId("id"), safepayVerify);

// Post-case rating & feedback (patient ↔ doctor), only once completed
router.post("/:id/review",  protect, authorize("patient", "doctor"),          writeLimiter, validateObjectId("id"), submitReview);
router.get("/:id/reviews",  protect, authorize("patient", "doctor", "admin"),               validateObjectId("id"), getAppointmentReviews);
router.post("/:id/complete",           protect, authorize("doctor"),                              validateObjectId("id"), completeAppointment);
router.post("/:id/cancel",             protect, authorize("patient"),                             validateObjectId("id"), cancelAppointment);
router.patch("/:id/seen-completed",    protect, authorize("patient"),                             validateObjectId("id"), markCompletedSeen);
router.get( "/:id/discharge-summary",  protect, authorize("doctor", "patient"),                   validateObjectId("id"), getDischargeSummary);

module.exports = router;
