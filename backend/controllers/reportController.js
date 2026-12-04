const asyncHandler  = require("../utils/asyncHandler");
const reportService = require("../services/reportService");
const pdfReportService = require("../services/pdfReportService");

const getReport = asyncHandler(async (req, res) => {
  const report = await reportService.getReport(req.params.id, req.user);
  res.json(report);
});

const getReportsForPatient = asyncHandler(async (req, res) => {
  const result = await reportService.getReportsForPatient(req.params.patientId, req.user, req.query);
  res.json(result);
});

const getReportForSession = asyncHandler(async (req, res) => {
  const report = await reportService.getReportForSession(req.params.sessionId, req.user);
  res.json(report);
});

// GET /api/reports/:id/pdf?version=doctor|patient&disposition=attachment|inline → { url, filename, expires_in }
const downloadReportPdf = asyncHandler(async (req, res) => {
  res.json(await pdfReportService.sessionReportPdf(req.params.id, req.user, {
    version:     req.query.version,
    disposition: req.query.disposition,
  }));
});

module.exports = { getReport, getReportsForPatient, getReportForSession, downloadReportPdf };
