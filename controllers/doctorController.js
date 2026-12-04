const asyncHandler   = require("../utils/asyncHandler");
const doctorService  = require("../services/doctorService");
const { SPECIALTIES } = require("../constants/specialties");

const register = asyncHandler(async (req, res) => {
  const result = await doctorService.registerDoctor(req.body);
  res.status(201).json(result);
});

const searchDoctors = asyncHandler(async (req, res) => {
  const result = await doctorService.searchDoctors(req.query);
  res.json(result);
});

const getSpecialties = (req, res) => {
  res.json({ specialties: SPECIALTIES });
};

const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await doctorService.getMyProfile(req.user._id);
  res.json(profile);
});

const updateMyPhoto = asyncHandler(async (req, res) => {
  res.json(await doctorService.updateMyPhoto(req.user._id, req.body));
});

const removeMyPhoto = asyncHandler(async (req, res) => {
  res.json(await doctorService.removeMyPhoto(req.user._id));
});

const updateMyProfile = asyncHandler(async (req, res) => {
  const profile = await doctorService.updateMyProfile(req.user._id, req.body);
  res.json(profile);
});

const getDoctorById = asyncHandler(async (req, res) => {
  const profile = await doctorService.getDoctorById(req.params.id);
  res.json(profile);
});

const getDoctorAvailableDates = asyncHandler(async (req, res) => {
  const result = await doctorService.getDoctorAvailableDates(req.params.id);
  res.json(result);
});

const getDoctorAvailability = asyncHandler(async (req, res) => {
  const result = await doctorService.getDoctorAvailability(req.params.id, req.query.date);
  res.json(result);
});

const updateMyAvailability = asyncHandler(async (req, res) => {
  const avail = await doctorService.updateMyAvailability(req.user._id, req.body);
  res.json(avail);
});

const adminListDoctors = asyncHandler(async (req, res) => {
  const result = await doctorService.adminListDoctors(req.query);
  res.json(result);
});

const adminVerifyDoctor = asyncHandler(async (req, res) => {
  const result = await doctorService.adminVerifyDoctor(req.params.id, req.body, req.user._id);
  res.json(result);
});

const getDashboardSummary = asyncHandler(async (req, res) => {
  const result = await doctorService.getDashboardSummary(req.params.id, req.user);
  res.json(result);
});

const { extractCnicFields }   = require("../services/textractService");
const { verifyDoctor }        = require("../services/pmdcService");
const { compareFaces }        = require("../services/rekognitionService");
const storage                 = require("../services/storageService");
const { AppError }            = require("../utils/errors");

// Registration happens before the account exists, so these uploads wait in a
// temporary folder (deleted by an S3 lifecycle rule after a day) and are moved
// to the doctor's own folder when registration succeeds.
const REG_CNIC_PREFIX   = "doctor-registrations/cnic/";
const REG_SELFIE_PREFIX = "doctor-registrations/selfies/";

function jpegBuffer(base64, field) {
  const buf = Buffer.from(String(base64).replace(/^data:[^;]+;base64,/, ""), "base64");
  const type = storage.sniffContentType(buf);
  if (type !== "image/jpeg" && type !== "image/png") throw new AppError(`${field} must be a JPG or PNG image`, 400);
  return { buf, type };
}

const extractCnic = asyncHandler(async (req, res) => {
  const { cnic_image_base64 } = req.body;
  if (!cnic_image_base64) {
    return res.status(400).json({ error: "cnic_image_base64 is required" });
  }

  const { buf, type } = jpegBuffer(cnic_image_base64, "cnic_image_base64");

  // Extract fields and store the image in parallel
  const [extracted, cnicRef] = await Promise.all([
    extractCnicFields(cnic_image_base64),
    storage.putObject(REG_CNIC_PREFIX, buf, { contentType: type }),
  ]);

  res.json({ ...extracted, cnic_image_url: cnicRef });
});

// POST /api/doctors/verify-pmdc
// Body: { pmdc_number, name_from_cnic, father_name_from_cnic, typed_name, specialty }
// name_from_cnic / father_name_from_cnic come from /verify-cnic (Textract)
const verifyPmdc = asyncHandler(async (req, res) => {
  const { pmdc_number, name_from_cnic, father_name_from_cnic, typed_name, specialty } = req.body;
  if (!pmdc_number)
    return res.status(400).json({ error: "pmdc_number is required" });
  if (!name_from_cnic || !father_name_from_cnic)
    return res.status(400).json({ error: "name_from_cnic and father_name_from_cnic are required (run /verify-cnic first)" });

  const result = await verifyDoctor({
    pmdcNumber:        pmdc_number,
    nameFromCnic:      name_from_cnic,
    fatherNameFromCnic: father_name_from_cnic,
    typedName:         typed_name || "",
    specialty:         specialty  || "",
  });
  res.json(result);
});

// POST /api/doctors/verify-selfie
// Body: { selfie_image_base64, cnic_image_url }
// Returns: { selfie_url, similarity, confidence_band }
// If confidence_band === "no_match" the frontend must ask the doctor to retake.
const verifySelfie = asyncHandler(async (req, res) => {
  const { selfie_image_base64, cnic_image_url } = req.body;
  if (!selfie_image_base64)
    return res.status(400).json({ error: "selfie_image_base64 is required" });
  if (!cnic_image_url)
    return res.status(400).json({ error: "cnic_image_url is required (run /verify-cnic first)" });

  // Only accept the CNIC this registration flow uploaded
  const cnicRef = storage.refFromClientValue(cnic_image_url, REG_CNIC_PREFIX);
  if (!cnicRef)
    return res.status(400).json({ error: "cnic_image_url is not a valid CNIC upload — please re-upload your CNIC" });
  const { buf, type } = jpegBuffer(selfie_image_base64, "selfie_image_base64");

  // Store the selfie and run face comparison in parallel
  const [selfieRef, comparison] = await Promise.all([
    storage.putObject(REG_SELFIE_PREFIX, buf, { contentType: type }),
    compareFaces(cnicRef, buf),
  ]);

  res.json({
    selfie_url:       selfieRef,
    similarity:       comparison.similarity,
    confidence_band:  comparison.confidence_band,
    ...(comparison.reason ? { reason: comparison.reason } : {}),
  });
});

const resendVerification = asyncHandler(async (req, res) => {
  res.json(await doctorService.resendDoctorVerificationEmail(req.body.email));
});

module.exports = {
  REG_CNIC_PREFIX,
  REG_SELFIE_PREFIX,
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
};
