// =============================================================================
// Backend/services/storageService.js — private media storage on S3
//
// Files live in a private bucket. MongoDB stores a reference "s3:<key>", never
// a URL. Responses swap references for presigned links that expire after an
// hour (middleware/signMedia.js), so a copied link stops working on its own.
// =============================================================================
const crypto = require("crypto");
const {
  S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, CopyObjectCommand,
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const logger = require("../utils/logger");

const REF_PREFIX       = "s3:";
const URL_TTL_SECONDS  = 60 * 60;
// Reuse a signed link while it has this long left, so browsers can cache images
const REUSE_MIN_LEFT_MS = 15 * 60 * 1000;
const MAX_CACHED_URLS  = 5000;

const EXTENSIONS = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
  "application/pdf": ".pdf", "application/zip": ".zip", "application/dicom": ".dcm",
  "audio/mp4": ".m4a", "audio/mpeg": ".mp3", "audio/webm": ".webm", "audio/wav": ".wav",
  "audio/ogg": ".ogg", "audio/aac": ".aac",
};

function bucket() {
  const name = process.env.S3_MEDIA_BUCKET;
  if (!name) throw new Error("S3_MEDIA_BUCKET is not set");
  return name;
}

function region() {
  return process.env.AWS_REGION || "ap-southeast-2";
}

let _client;
function client() {
  _client ??= new S3Client({ region: region() });
  return _client;
}

// The stored Content-Type comes from the file's own bytes, never from the client,
// so an upload can't be served back as HTML or script.
function sniffContentType(buf) {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "application/pdf";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF") {
    const kind = buf.toString("latin1", 8, 12);
    if (kind === "WEBP") return "image/webp";
    if (kind === "WAVE") return "audio/wav";
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return "application/zip";
  if (buf.length >= 132 && buf.toString("latin1", 128, 132) === "DICM") return "application/dicom";
  if (buf.length >= 8 && buf.toString("latin1", 4, 8) === "ftyp") return "audio/mp4";
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "audio/webm";
  if (buf.length >= 4 && buf.toString("latin1", 0, 4) === "OggS") return "audio/ogg";
  if (buf.length >= 3 && buf.toString("latin1", 0, 3) === "ID3") return "audio/mpeg";
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return "audio/aac";
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return "audio/mpeg";
  return "application/octet-stream";
}

function isRef(value) {
  return typeof value === "string" && value.startsWith(REF_PREFIX) && value.length > REF_PREFIX.length;
}

function keyOf(ref) {
  return ref.slice(REF_PREFIX.length);
}

// Uploads a buffer under `folder` with a random file name; returns its reference.
async function putObject(folder, buffer, { contentType } = {}) {
  const type = contentType || sniffContentType(buffer);
  const key  = `${folder.replace(/\/+$/, "")}/${crypto.randomUUID()}${EXTENSIONS[type] ?? ""}`;
  await client().send(new PutObjectCommand({
    Bucket:      bucket(),
    Key:         key,
    Body:        buffer,
    ContentType: type,
    // Anything not shown inline (zip, dicom, unknown) downloads instead of opening
    ContentDisposition: /^(image|audio)\/|^application\/pdf$/.test(type) ? "inline" : "attachment",
    CacheControl: "private, max-age=3600",
  }));
  return REF_PREFIX + key;
}

// Stores a buffer at an exact key (used for generated files that are looked up
// again by their path, e.g. cached report PDFs). Returns the reference.
async function putObjectAt(key, buffer, { contentType, contentDisposition } = {}) {
  const type = contentType || sniffContentType(buffer);
  await client().send(new PutObjectCommand({
    Bucket:             bucket(),
    Key:                key,
    Body:               buffer,
    ContentType:        type,
    ContentDisposition: contentDisposition,
    CacheControl:       "private, max-age=3600",
  }));
  return REF_PREFIX + key;
}

// Reads an object back into memory (e.g. to embed an image in a PDF).
async function getObjectBuffer(ref) {
  const out = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: keyOf(ref) }));
  return Buffer.from(await out.Body.transformToByteArray());
}

// Moves an object to a new folder (keeps its file name); returns the new reference.
async function moveObject(ref, folder) {
  const source = keyOf(ref);
  const key = `${folder.replace(/\/+$/, "")}/${source.split("/").pop()}`;
  await client().send(new CopyObjectCommand({
    Bucket: bucket(), Key: key, CopySource: `${bucket()}/${encodeURIComponent(source).replace(/%2F/g, "/")}`,
  }));
  await deleteObject(ref);
  return REF_PREFIX + key;
}

// Best effort: a leftover file is harmless, a failed request must not break the caller.
async function deleteObject(ref) {
  if (!isRef(ref)) return;
  try {
    await client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: keyOf(ref) }));
  } catch (err) {
    logger.warn({ err: err?.message, key: keyOf(ref) }, "S3 delete failed");
  }
}

const urlCache = new Map();

// Presigned GET link for a reference. Non-references (empty, legacy) pass through.
// `contentDisposition` overrides how the browser treats the file for this link
// only (e.g. 'attachment; filename="report.pdf"' to force a download).
async function signedUrl(ref, { contentDisposition } = {}) {
  if (!isRef(ref)) return ref;
  const cacheKey = contentDisposition ? `${ref}\n${contentDisposition}` : ref;
  const hit = urlCache.get(cacheKey);
  if (hit && hit.expiresAt - Date.now() > REUSE_MIN_LEFT_MS) return hit.url;

  const url = await getSignedUrl(
    client(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key:    keyOf(ref),
      ...(contentDisposition ? { ResponseContentDisposition: contentDisposition } : {}),
    }),
    { expiresIn: URL_TTL_SECONDS },
  );
  if (urlCache.size >= MAX_CACHED_URLS) urlCache.delete(urlCache.keys().next().value);
  urlCache.set(cacheKey, { url, expiresAt: Date.now() + URL_TTL_SECONDS * 1000 });
  return url;
}

// Turns a value a client sent back (a reference or a signed link we handed out)
// into a reference — but only if it points into `keyPrefix` in our bucket.
function refFromClientValue(value, keyPrefix) {
  if (typeof value !== "string" || !value) return null;
  let key = null;
  if (isRef(value)) {
    key = keyOf(value);
  } else {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.hostname === `${bucket()}.s3.${region()}.amazonaws.com`) {
        key = decodeURIComponent(url.pathname.slice(1));
      }
    } catch {
      return null;
    }
  }
  if (!key || !key.startsWith(keyPrefix) || key.includes("..")) return null;
  return REF_PREFIX + key;
}

// For AWS services that read straight from the bucket (Rekognition).
function s3Location(ref) {
  return { Bucket: bucket(), Name: keyOf(ref) };
}

module.exports = {
  URL_TTL_SECONDS,
  isRef,
  putObject,
  putObjectAt,
  getObjectBuffer,
  moveObject,
  deleteObject,
  signedUrl,
  refFromClientValue,
  s3Location,
  sniffContentType,
};
