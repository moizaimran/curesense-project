// =============================================================================
// Backend/middleware/signMedia.js — swap stored media references for signed links
//
// Wraps res.json: any field named in MEDIA_FIELDS whose value is an "s3:<key>"
// reference becomes a presigned link valid for an hour. Only these field names
// are touched, so text a user typed (a chat message, a name) is never signed.
// The route already decided the caller may see the record, so it may see its files.
// =============================================================================
const { isRef, signedUrl } = require("../services/storageService");
const logger = require("../utils/logger");

const MEDIA_FIELDS = new Set([
  "photo_url", "profile_photo_url", "cnic_image_url", "selfie_url", "pmdc_certificate_url",
  "attachment_url", "file_url", "voice_message_url", "audioUrl",
  "storage_url", "zip_url", "canvas_url",
]);

function collectRefs(node, found) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, found);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (MEDIA_FIELDS.has(key) && isRef(value)) found.push({ node, key });
      else if (value && typeof value === "object") collectRefs(value, found);
    }
  }
}

function signMedia(req, res, next) {
  const send = res.json.bind(res);
  res.json = (body) => {
    // Serialise first (Mongoose documents, ObjectIds, Dates) exactly as Express would
    const text = JSON.stringify(body);
    if (text === undefined || !text.includes('"s3:')) return send(body);

    const plain = JSON.parse(text);
    const found = [];
    collectRefs(plain, found);
    if (!found.length) return send(plain);

    Promise.all(found.map(async (slot) => {
      try {
        slot.node[slot.key] = await signedUrl(slot.node[slot.key]);
      } catch (err) {
        logger.error({ err: err?.message, field: slot.key }, "Could not sign media link");
        slot.node[slot.key] = null;
      }
    })).then(() => send(plain));
    return res;
  };
  next();
}

module.exports = { signMedia, MEDIA_FIELDS };
