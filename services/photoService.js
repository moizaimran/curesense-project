// =============================================================================
// Backend/services/photoService.js — profile photo validation + S3 upload
// Shared by doctors, patients and admins.
// =============================================================================
const sharp        = require("sharp");
const { AppError } = require("../utils/errors");
const storage      = require("./storageService");

const PHOTO_MAX_BYTES = 3 * 1024 * 1024;

// Detect the real image type from the first bytes (don't trust the client's mime type)
function photoType(base64) {
  const b = Buffer.from(String(base64).slice(0, 24), "base64");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

const PHOTO_SIZE = 400;

// Validate a base64 photo, square-crop it to 400×400 and store it under `folder`.
// Returns the new storage reference; `previous` (the photo being replaced) is deleted.
async function uploadProfilePhoto(image_base64, { folder, previous } = {}) {
  if (!image_base64 || typeof image_base64 !== "string") throw new AppError("image_base64 is required", 400);
  const clean = image_base64.replace(/^data:[^;]+;base64,/, "");
  if ((clean.length * 3) / 4 > PHOTO_MAX_BYTES) throw new AppError("Photo must be under 3 MB", 400);
  if (!photoType(clean)) throw new AppError("Please upload a JPG, PNG or WebP image", 400);

  let resized;
  try {
    // .rotate() applies the phone's EXIF orientation; output drops all metadata (incl. GPS)
    resized = await sharp(Buffer.from(clean, "base64"))
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: "cover", position: sharp.strategy.attention })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AppError("That image couldn't be read — please choose another photo", 400);
  }

  let ref;
  try {
    ref = await storage.putObject(folder, resized, { contentType: "image/jpeg" });
  } catch {
    throw new AppError("Could not upload the photo — please try again", 502);
  }
  if (previous) await storage.deleteObject(previous);
  return ref;
}

module.exports = { uploadProfilePhoto, photoType, PHOTO_MAX_BYTES };
