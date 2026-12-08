const asyncHandler   = require("../utils/asyncHandler");
const imageService   = require("../services/imageService");
const pdfReportService = require("../services/pdfReportService");

const uploadImage = asyncHandler(async (req, res) => {
  const result = await imageService.uploadImage(req.body, req.user);
  res.status(202).json(result);
});

const uploadForSession = asyncHandler(async (req, res) => {
  const result = await imageService.uploadForSession(req.body, req.user);
  res.status(202).json(result);
});

const listImages = asyncHandler(async (req, res) => {
  const records = await imageService.listImages(req.user._id, req.query);
  res.json(records);
});

const listPatientImages = asyncHandler(async (req, res) => {
  const records = await imageService.listPatientImages(req.params.patientId, req.user, req.query);
  res.json(records);
});

const getImageStatus = asyncHandler(async (req, res) => {
  const record = await imageService.getImageStatus(req.params.id, req.user._id);
  res.json(record);
});

const deleteImage = asyncHandler(async (req, res) => {
  const result = await imageService.deleteImage(req.params.id, req.user._id);
  res.json(result);
});

// GET /api/images/:id/pdf?disposition=attachment|inline → { url, filename, expires_in }
const downloadImagePdf = asyncHandler(async (req, res) => {
  res.json(await pdfReportService.imageReportPdf(req.params.id, req.user, { disposition: req.query.disposition }));
});

// POST /api/images/:id/share { appointment_id, note?, client_id? } — patient shares a scan with that appointment's doctor
const shareImage = asyncHandler(async (req, res) => {
  res.status(201).json(await require("../services/messagingService").shareScan(req.params.id, req.body, req.user));
});

// DELETE /api/images/:id/share/:appointmentId — patient stops sharing; the doctor loses access
const unshareImage = asyncHandler(async (req, res) => {
  res.json(await require("../services/messagingService").unshareScan(req.params.id, req.params.appointmentId, req.user));
});

const retryAnalysisHandler = asyncHandler(async (req, res) => {
  res.json(await imageService.retryAnalysis(req.params.id, req.user._id));
});

module.exports = { uploadImage, uploadForSession, listImages, listPatientImages, getImageStatus, deleteImage, downloadImagePdf, shareImage, unshareImage, retryAnalysisHandler };
