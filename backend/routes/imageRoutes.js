// =============================================================================
// Backend/routes/imageRoutes.js
// =============================================================================
const express  = require("express");
const router   = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { writeLimiter }       = require("../middleware/rateLimiter");
const { validateObjectId }   = require("../middleware/validate");
const { uploadImage, uploadForSession, listImages, listPatientImages, getImageStatus, deleteImage, downloadImagePdf, shareImage, unshareImage, retryAnalysisHandler } = require("../controllers/imageController");

router.use(protect);

// Upload is write-heavy and triggers an AI background job — rate limited
router.post("/",                          authorize("patient"), writeLimiter, uploadImage);
// Post-session: patient uploads a scan after an interview; triggers MedGemma + clinical correlation
router.post("/upload-for-session",        authorize("patient"), writeLimiter, uploadForSession);
router.get("/",                           listImages);
// Doctor/admin view of a patient's scan analyses — never returns raw file URLs
router.get("/patient/:patientId",         authorize("doctor", "admin"), validateObjectId("patientId"), listPatientImages);
router.get("/:id",                        validateObjectId("id"), getImageStatus);
// Analysis report as a PDF (rendered once, cached in S3) → signed download link
router.get("/:id/pdf",                    writeLimiter, validateObjectId("id"), downloadImagePdf);
// Share a scan into one of the patient's consultations (only that doctor gains access); unshare removes it
router.post("/:id/share",                         authorize("patient"), writeLimiter, validateObjectId("id"), shareImage);
router.delete("/:id/share/:appointmentId",        authorize("patient"), validateObjectId("id", "appointmentId"), unshareImage);
// Retry a failed or unavailable scan — re-fetches original file from S3 and re-runs analysis
router.post("/:id/retry",                authorize("patient"), writeLimiter, validateObjectId("id"), retryAnalysisHandler);
// Soft delete — sets deleted_at, keeps record in DB for audit
router.patch("/:id/delete",              validateObjectId("id"), deleteImage);

module.exports = router;
