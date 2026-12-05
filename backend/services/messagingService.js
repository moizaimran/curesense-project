// =============================================================================
// Backend/services/messagingService.js — patient ↔ doctor consultation chat
//
// Messages live on the appointment (appointment.queries). Sending stays on the
// REST API; every change is then pushed over Socket.io (services/realtime.js).
//
// Rules
//   · Only the appointment's patient and its approved doctor can post.
//     (Admins can read, not post.)
//   · No messages on cancelled / rejected / no-show appointments.
//   · A client_id makes sending idempotent: a retry is not stored twice.
//   · Shared scans become a message with the scan attached; unsharing removes
//     the attachment and the doctor's access.
// =============================================================================
const { AppError }         = require("../utils/errors");
const { canAccessPatient } = require("../middleware/auth");
const storage              = require("./storageService");
const realtime             = require("./realtime");
const activity             = require("./activityNotifications");
const Appointment          = require("../models/Appointment");
const DoctorProfile        = require("../models/DoctorProfile");
const ImageUpload          = require("../models/ImageUpload");
const User                 = require("../models/User");

const MAX_MESSAGE_CHARS = 2000;
const MAX_NOTE_CHARS    = 500;
const CLOSED_STATUSES   = new Set(["cancelled", "rejected", "no_show"]);
const SHAREABLE_STATUSES = new Set(["confirmed", "completed"]);
const CLIENT_ID         = /^[A-Za-z0-9_-]{8,64}$/;
const SCAN_LABEL        = { xray: "X-ray", ct_mri: "CT/MRI scan", pdf: "lab report" };

// ── Access ────────────────────────────────────────────────────────────────────

// "patient" | "doctor" | "admin" (read only) | null
async function conversationRole(appointment, user, { forReading = false } = {}) {
  if (user.role === "patient")
    return String(appointment.patient_id) === String(user.patient_id) ? "patient" : null;
  if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id").lean();
    if (!profile || String(appointment.doctor_id) !== String(profile._id)) return null;
    // The doctor only gets the conversation once the appointment is admin-approved
    return (await canAccessPatient(user, appointment.patient_id)) ? "doctor" : null;
  }
  if (user.role === "admin" && forReading) return "admin";
  return null;
}

async function otherPartyUserId(appointment, sender) {
  if (sender === "patient") {
    return (await DoctorProfile.findById(appointment.doctor_id).select("user_id").lean())?.user_id || null;
  }
  return (await User.findOne({ patient_id: appointment.patient_id }).select("_id").lean())?._id || null;
}

// Socket payloads don't go through the HTTP signing middleware, so sign here
async function signMessage(message) {
  const plain = typeof message?.toObject === "function" ? message.toObject() : { ...message };
  if (storage.isRef(plain.attachment_url)) plain.attachment_url = await storage.signedUrl(plain.attachment_url);
  return plain;
}

async function publish(appointment, event, message, sender) {
  realtime.emitToAppointment(appointment._id, event, { appointmentId: String(appointment._id), message: await signMessage(message) });
  if (sender) {
    realtime.emitToUser(await otherPartyUserId(appointment, sender), "conversation:activity", { appointmentId: String(appointment._id), from: sender });
  }
}

// Push the current state of one message (e.g. image analysis finished)
async function publishMessageUpdate(appointmentId, messageId) {
  const appointment = await Appointment.findOne({ _id: appointmentId, "queries._id": messageId }, { "queries.$": 1 }).lean();
  const message = appointment?.queries?.[0];
  if (message) await publish({ _id: appointmentId }, "message:updated", message);
}

// ── Send ──────────────────────────────────────────────────────────────────────

function checkClientId(clientId) {
  if (clientId === undefined || clientId === null) return null;
  if (typeof clientId !== "string" || !CLIENT_ID.test(clientId)) throw new AppError("client_id must be 8–64 letters, digits, - or _", 400);
  return clientId;
}

// Appends a message unless one with the same client_id already exists. Returns
// { message, duplicate }.
async function appendMessage(appointmentId, doc, sender) {
  const filter = { _id: appointmentId };
  if (doc.client_id) filter["queries.client_id"] = { $ne: doc.client_id };
  const update = { $push: { queries: doc }, $set: sender === "patient" ? { has_unread_patient_query: true } : { has_unread_doctor_reply: true } };

  const updated = await Appointment.findOneAndUpdate(filter, update, { new: true });
  if (updated) return { appointment: updated, message: updated.queries[updated.queries.length - 1], duplicate: false };

  // Lost the race to an identical retry: hand back the message that was stored
  const existing = await Appointment.findById(appointmentId);
  return { appointment: existing, message: existing.queries.find((q) => q.client_id === doc.client_id), duplicate: true };
}

async function sendMessage(appointmentId, body = {}, user) {
  const { message, file_base64, mime_type, original_filename } = body;
  if (message !== undefined && message !== null && typeof message !== "string") throw new AppError("message must be text", 400);
  if (file_base64 !== undefined && file_base64 !== null && typeof file_base64 !== "string") throw new AppError("file_base64 must be text", 400);
  const text = (message || "").trim();
  if (!text && !file_base64) throw new AppError("message or file_base64 is required", 400);
  if (text.length > MAX_MESSAGE_CHARS) throw new AppError(`message must be ${MAX_MESSAGE_CHARS} characters or fewer`, 400);
  const clientId = checkClientId(body.client_id);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  const sender = await conversationRole(appointment, user);
  if (sender !== "patient" && sender !== "doctor") throw new AppError("Access denied", 403);
  if (CLOSED_STATUSES.has(appointment.status))
    throw new AppError(`This conversation is closed — the appointment was ${appointment.status.replace(/_/g, " ")}`, 422);

  // Fast path for a retry: nothing new is created (not even the image record)
  if (clientId) {
    const existing = appointment.queries.find((q) => q.client_id === clientId);
    if (existing) return { query: existing, duplicate: true, has_unread_patient_query: appointment.has_unread_patient_query };
  }

  let doc = { sender, message: text, kind: "text", created_at: new Date(), read: false, client_id: clientId };
  let imageRecord = null;
  if (file_base64) {
    const imageService = require("./imageService");
    imageRecord = await imageService.createChatImageRecord({
      userId: user._id, appointmentId, fileBase64: file_base64, mimeType: mime_type, filename: original_filename,
    });
    doc = { ...doc, kind: "image", attachment_status: "analyzing", image_upload_id: imageRecord._id };
  }

  const result = await appendMessage(appointment._id, doc, sender);
  if (result.duplicate) {
    return { query: result.message, duplicate: true, has_unread_patient_query: result.appointment.has_unread_patient_query };
  }

  if (imageRecord) {
    require("./imageService").startChatImageBackground({
      recordId:        imageRecord._id,
      fileBase64:      file_base64,
      uploadType:      imageRecord.upload_type,
      mimeType:        mime_type,
      filename:        original_filename || "chat-image",
      appointmentId:   appointment._id,
      queryMessageId:  result.message._id,
      doctorProfileId: appointment.doctor_id,
      sender,
    });
  }

  await publish(appointment, "message:new", result.message, sender);
  activity.newMessage(appointment, sender);
  return { query: result.message, has_unread_patient_query: result.appointment.has_unread_patient_query };
}

// ── Read receipts ─────────────────────────────────────────────────────────────

// Marks the other side's messages as read for whoever opened the chat
async function markRead(appointmentId, user) {
  const appointment = await Appointment.findById(appointmentId).select("patient_id doctor_id status");
  if (!appointment) throw new AppError("Appointment not found", 404);
  const role = await conversationRole(appointment, user);
  if (role !== "patient" && role !== "doctor") throw new AppError("Access denied", 403);

  const otherSide = role === "patient" ? "doctor" : "patient";
  await Appointment.updateOne(
    { _id: appointmentId },
    {
      $set: {
        [role === "patient" ? "has_unread_doctor_reply" : "has_unread_patient_query"]: false,
        "queries.$[msg].read": true,
      },
    },
    { arrayFilters: [{ "msg.sender": otherSide, "msg.read": false }] },
  );
  realtime.emitToAppointment(appointmentId, "messages:read", { appointmentId: String(appointmentId), reader: role });
  return { message: "Messages marked as read" };
}

// ── Share a scan ──────────────────────────────────────────────────────────────

async function loadOwnScan(imageId, user) {
  if (user.role !== "patient") throw new AppError("Only the patient can share their scans", 403);
  const record = await ImageUpload.findOne({ _id: imageId, user_id: user._id, deleted_at: null });
  if (!record) throw new AppError("Upload not found", 404);
  return record;
}

async function shareScan(imageId, body = {}, user) {
  const record = await loadOwnScan(imageId, user);
  if (record.status === "processing") throw new AppError("This scan is still being analysed — share it once the analysis is ready", 409);

  const appointmentId = body.appointment_id;
  if (typeof appointmentId !== "string" || !/^[a-f0-9]{24}$/i.test(appointmentId)) throw new AppError("appointment_id is required", 400);
  if (body.note !== undefined && typeof body.note !== "string") throw new AppError("note must be text", 400);
  const note = (body.note || "").trim();
  if (note.length > MAX_NOTE_CHARS) throw new AppError(`note must be ${MAX_NOTE_CHARS} characters or fewer`, 400);
  const clientId = checkClientId(body.client_id);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment || String(appointment.patient_id) !== String(user.patient_id)) throw new AppError("Appointment not found", 404);
  if (!SHAREABLE_STATUSES.has(appointment.status))
    throw new AppError("You can share scans once the appointment is confirmed", 409);
  if (record.shared_with.some((s) => String(s.appointment_id) === String(appointment._id) && !s.revoked_at))
    throw new AppError("This scan is already shared with this doctor", 409);

  const image = record.upload_type === "ct_mri" ? (record.canvas_url || record.storage_url) : record.storage_url;
  // Old demo uploads lost their files in the move to S3 — don't post an empty attachment
  if (!storage.isRef(image))
    throw new AppError("This scan's image file is no longer available. Please upload the scan again, then share it.", 422);
  const result = await appendMessage(appointment._id, {
    sender: "patient", kind: "shared_scan", message: note, created_at: new Date(), read: false, client_id: clientId,
    image_upload_id: record._id,
    attachment_url: storage.isRef(image) ? image : null,
    attachment_status: record.status === "complete" ? "analyzed" : "failed",
    ai_analysis: record.analysis_result || null,
  }, "patient");
  if (result.duplicate) return { message: result.message, duplicate: true };

  await ImageUpload.updateOne({ _id: record._id }, {
    $push: { shared_with: { appointment_id: appointment._id, doctor_id: appointment.doctor_id, message_id: result.message._id, shared_at: new Date() } },
  });

  await publish(appointment, "message:new", result.message, "patient");
  activity.scanShared(appointment, SCAN_LABEL[record.upload_type] || "scan");
  return { message: result.message };
}

async function unshareScan(imageId, appointmentId, user) {
  const record = await loadOwnScan(imageId, user);
  const share = record.shared_with.find((s) => String(s.appointment_id) === String(appointmentId) && !s.revoked_at);
  if (!share) throw new AppError("This scan isn't shared with that doctor", 404);

  const now = new Date();
  await ImageUpload.updateOne(
    { _id: record._id },
    { $set: { "shared_with.$[s].revoked_at": now } },
    { arrayFilters: [{ "s.appointment_id": share.appointment_id, "s.revoked_at": null }] },
  );
  // Strip the attachment from the chat message as well
  if (share.message_id) {
    await Appointment.updateOne(
      { _id: share.appointment_id, "queries._id": share.message_id },
      { $set: {
        "queries.$.revoked_at": now, "queries.$.attachment_url": null,
        "queries.$.ai_analysis": null, "queries.$.attachment_status": null,
      } },
    );
    await publishMessageUpdate(share.appointment_id, share.message_id);
  }
  return { message: "Scan is no longer shared" };
}

// Patient view: which of their appointments a scan is currently shared with
function activeShares(record) {
  return (record.shared_with || [])
    .filter((s) => !s.revoked_at)
    .map((s) => ({ appointment_id: s.appointment_id, shared_at: s.shared_at }));
}

module.exports = {
  conversationRole,
  sendMessage,
  markRead,
  shareScan,
  unshareScan,
  activeShares,
  publishMessageUpdate,
  signMessage,
};
