// =============================================================================
// Backend/routes/prescriptionRoutes.js — prescription documents by id
// (issuing and listing live under /api/appointments/:id/prescription)
// =============================================================================
const express = require("express");
const router  = express.Router();
const { protect }          = require("../middleware/auth");
const { writeLimiter }     = require("../middleware/rateLimiter");
const { validateObjectId } = require("../middleware/validate");
const { downloadPrescriptionPdf } = require("../controllers/prescriptionController");

// Patient, their doctor or an admin (checked in the service) → signed PDF link
router.get("/:id/pdf", protect, writeLimiter, validateObjectId("id"), downloadPrescriptionPdf);

module.exports = router;
