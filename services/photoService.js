// =============================================================================
// Backend/services/photoService.js — profile photo validation + Cloudinary upload
// Shared by doctors, patients and admins.
// =============================================================================
const { AppError } = require("../utils/errors");

const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

// Detect the real image type from the first bytes (don't trust the client's mime type)
function photoType(base64) {
  const b = Buffer.from(String(base64).slice(0, 24), "base64");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

// Validate a base64 photo and upload it, square-cropped around the face.
// One photo per owner: `publicId` is stable, so re-uploads replace the old one.
async function uploadProfilePhoto(image_base64, { folder, publicId }) {
  if (!image_base64 || typeof image_base64 !== "string") throw new AppError("image_base64 is required", 400);
  const clean = image_base64.replace(/^data:[^;]+;base64,/, "");
  if ((clean.length * 3) / 4 > PHOTO_MAX_BYTES) throw new AppError("Photo must be under 3 MB", 400);
  const mime = photoType(clean);
  if (!mime) throw new AppError("Please upload a JPG, PNG or WebP image", 400);

  const cloudinary = require("../config/cloudinary");
  try {
    const up = await cloudinary.uploader.upload(`data:${mime};base64,${clean}`, {
      folder,
      public_id: String(publicId),
      overwrite: true,
      invalidate: true,
      resource_type: "image",
      transformation: [{ width: 400, height: 400, crop: "fill", gravity: "face" }],
    });
    return up.secure_url;
  } catch {
    throw new AppError("Could not upload the photo — please try again", 502);
  }
}

module.exports = { uploadProfilePhoto, photoType, PHOTO_MAX_BYTES };
