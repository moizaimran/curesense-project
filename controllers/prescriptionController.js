const asyncHandler        = require("../utils/asyncHandler");
const prescriptionService = require("../services/prescriptionService");
const pdfReportService    = require("../services/pdfReportService");

// POST /api/appointments/:id/prescription (the appointment's doctor) → new version
const issuePrescription = asyncHandler(async (req, res) => {
  res.status(201).json({ prescription: await prescriptionService.issuePrescription(req.params.id, req.body, req.user) });
});

// GET /api/appointments/:id/prescription → { prescription, versions }
const getPrescription = asyncHandler(async (req, res) => {
  res.json(await prescriptionService.getForAppointment(req.params.id, req.user));
});

// GET /api/prescriptions/:id/pdf?disposition=attachment|inline → { url, filename, expires_in }
const downloadPrescriptionPdf = asyncHandler(async (req, res) => {
  res.json(await pdfReportService.prescriptionPdf(req.params.id, req.user, { disposition: req.query.disposition }));
});

module.exports = { issuePrescription, getPrescription, downloadPrescriptionPdf };
