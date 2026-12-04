const express  = require("express");
const router   = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { validateObjectId }   = require("../middleware/validate");
const {
  getReport,
  getReportsForPatient,
  getReportForSession,
  downloadReportPdf,
} = require("../controllers/reportController");
const { writeLimiter }       = require("../middleware/rateLimiter");

// Static paths before /:id
router.get("/patient/:patientId", protect, authorize("patient", "doctor", "admin"), validateObjectId("patientId"), getReportsForPatient);
router.get("/session/:sessionId", protect,                                           validateObjectId("sessionId"), getReportForSession);

// Single report — any authenticated user (access checked in service)
router.get("/:id",                protect, validateObjectId("id"), getReport);
// Report as a PDF (rendered once, cached in S3) → signed download link
router.get("/:id/pdf",            protect, writeLimiter, validateObjectId("id"), downloadReportPdf);

module.exports = router;
