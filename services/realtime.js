// =============================================================================
// Backend/services/realtime.js — Socket.io for live messaging
//
// · Handshake uses the same access token and rules as the HTTP API
//   (middleware/auth.authenticateAccessToken). The socket is disconnected when
//   that token expires; clients reconnect with a fresh one.
// · Each user is in "user:<id>" (conversation list updates). A client joins
//   "appointment:<id>" only after the same access check as reading messages.
// · Clients never send messages over the socket — sending stays on the REST
//   API (validation, rate limits, files). The socket only pushes updates.
//
// Events to clients:
//   message:new       { appointmentId, message }
//   message:updated   { appointmentId, message }   (analysis finished, scan unshared…)
//   messages:read     { appointmentId, reader: "patient" | "doctor" }
//   conversation:activity { appointmentId, from }   (to the other party's user room)
//   notification:new  { id, type, title, appointmentId }  (to the user's room — dashboard bell)
// =============================================================================
const { Server } = require("socket.io");
const mongoose   = require("mongoose");
const logger     = require("../utils/logger");
const { corsOrigin } = require("../middleware/corsOrigins");
const { authenticateAccessToken } = require("../middleware/auth");

let io = null;

const appointmentRoom = (id) => `appointment:${id}`;
const userRoom        = (id) => `user:${id}`;

async function authenticate(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token) return next(new Error("UNAUTHORIZED"));
    const result = await authenticateAccessToken(token);
    if (!result.user) return next(new Error(result.body?.code || "UNAUTHORIZED"));
    socket.data.user = result.user;
    socket.data.expiresAt = result.payload.exp * 1000;
    return next();
  } catch (err) {
    logger.warn({ err: err?.message }, "Socket authentication failed");
    return next(new Error("UNAUTHORIZED"));
  }
}

function onConnection(socket) {
  const user = socket.data.user;
  socket.join(userRoom(user._id));

  // Don't outlive the access token: the client reconnects with a fresh one
  const ttl = socket.data.expiresAt - Date.now();
  const expiry = setTimeout(() => socket.disconnect(true), Math.max(ttl, 0));
  socket.on("disconnect", () => clearTimeout(expiry));

  socket.on("conversation:join", async (data, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};
    const appointmentId = data?.appointmentId;
    if (typeof appointmentId !== "string" || !mongoose.isValidObjectId(appointmentId)) return reply({ ok: false, error: "Invalid appointment" });
    try {
      // Same rule as reading the conversation over HTTP
      const { conversationRole } = require("./messagingService");
      const Appointment = require("../models/Appointment");
      const appointment = await Appointment.findById(appointmentId).select("patient_id doctor_id status").lean();
      if (!appointment || !(await conversationRole(appointment, user, { forReading: true }))) {
        return reply({ ok: false, error: "Not found" });
      }
      socket.join(appointmentRoom(appointmentId));
      return reply({ ok: true });
    } catch (err) {
      logger.warn({ err: err?.message }, "conversation:join failed");
      return reply({ ok: false, error: "Could not join" });
    }
  });

  socket.on("conversation:leave", (data) => {
    if (typeof data?.appointmentId === "string") socket.leave(appointmentRoom(data.appointmentId));
  });
}

function init(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: corsOrigin, credentials: true },
    maxHttpBufferSize: 10_000, // clients only send small control events
  });
  io.use(authenticate);
  io.on("connection", onConnection);
  return io;
}

function emitToAppointment(appointmentId, event, payload) {
  io?.to(appointmentRoom(String(appointmentId))).emit(event, payload);
}

function emitToUser(userId, event, payload) {
  if (userId) io?.to(userRoom(String(userId))).emit(event, payload);
}

async function close() {
  if (io) await new Promise((resolve) => io.close(() => resolve()));
  io = null;
}

module.exports = { init, close, emitToAppointment, emitToUser };
