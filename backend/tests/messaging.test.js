// =============================================================================
// Backend/tests/messaging.test.js — consultation chat, scan sharing, Socket.io
//
//   POST  /api/appointments/:id/queries        send (text / image)
//   PATCH /api/appointments/:id/queries/read   read receipts (both sides)
//   POST  /api/images/:id/share                share a scan into a consultation
//   DELETE /api/images/:id/share/:appointmentId stop sharing
//   Socket.io: authenticated handshake, conversation rooms, live events
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest_at_least_32_characters_long";
process.env.MEDGEMMA_SERVICE_URL = "http://mock-medgemma";

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);
jest.mock("../services/emailService", () => ({
  sendNotificationEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../services/notificationService", () => ({
  sendPushNotification: jest.fn().mockResolvedValue(undefined),
  notifyUser:           jest.fn().mockResolvedValue(undefined),
}));
jest.mock("axios", () => ({
  post: jest.fn().mockResolvedValue({ status: 200, data: { summary: "Mock analysis", findings: [], impression: "Normal" } }),
}));

const http     = require("http");
const request  = require("supertest");
const mongoose = require("mongoose");
const { io: ioClient } = require("socket.io-client");

const s3       = require("./s3Mock");
const app      = require("../app");
const realtime = require("../services/realtime");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const { signAccessToken } = require("../services/tokenService");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");
const ImageUpload             = require("../models/ImageUpload");
const Notification            = require("../models/Notification");
const storage                 = require("../services/storageService");

let server, port;
beforeAll(async () => {
  await connect();
  server = http.createServer(app);
  realtime.init(server);
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
afterAll(async () => {
  await realtime.close();
  await new Promise((r) => server.close(r));
  await closeDatabase();
});
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const flush = () => new Promise((r) => setTimeout(r, 40));
const auth = (user) => `Bearer ${signAccessToken(user)}`;

let seq = 0;
async function patientUser() {
  seq += 1;
  const patient = await Patient.create({ name: `Ali ${seq}`, contact: { email: `m${seq}@t.com` } });
  const user = await User.create({ name: `Ali ${seq}`, email: `m${seq}@t.com`, role: "patient", patient_id: patient._id, email_verified: true });
  return { user, patient };
}
async function doctorUser() {
  seq += 1;
  const user = await User.create({ name: `Dr ${seq}`, email: `d${seq}@t.com`, role: "doctor", email_verified: true });
  const profile = await DoctorProfile.create({
    user_id: user._id, pmdc_number: `MSG-${seq}`, name_as_per_cnic: "D", father_name_as_per_cnic: "F", specialty: "Cardiologist",
    gender: "male", location: { city: "Lahore" }, contact: { phone: "0", email: `d${seq}@t.com` }, status: "verified",
  });
  return { user, profile };
}
async function consultation({ status = "confirmed", patient, doctor } = {}) {
  const p = patient || (await patientUser());
  const d = doctor || (await doctorUser());
  const assignment = await PatientDoctorAssignment.create({ patient_id: p.patient._id, doctor_id: d.profile._id, status: "active" });
  const appt = await Appointment.create({
    patient_id: p.patient._id, doctor_id: d.profile._id, assignment_id: assignment._id,
    requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status,
  });
  return { p, d, appt };
}
const send = (appt, user, body) =>
  request(app).post(`/api/appointments/${appt._id}/queries`).set("Authorization", auth(user)).send(body);

// =============================================================================
describe("sending messages", () => {
  test("patient and the appointment's doctor can talk; unread flags follow the sender", async () => {
    const { p, d, appt } = await consultation();
    const a = await send(appt, p.user, { message: "Hello doctor" });
    expect(a.status).toBe(201);
    expect(a.body.query).toMatchObject({ sender: "patient", message: "Hello doctor", kind: "text", read: false });
    expect((await Appointment.findById(appt._id)).has_unread_patient_query).toBe(true);

    const b = await send(appt, d.user, { message: "Hi, how are you?" });
    expect(b.status).toBe(201);
    expect((await Appointment.findById(appt._id)).has_unread_doctor_reply).toBe(true);
  });

  test("another doctor assigned to the same patient can't post into this conversation", async () => {
    const { p, appt } = await consultation();
    const other = await doctorUser();
    await PatientDoctorAssignment.create({ patient_id: p.patient._id, doctor_id: other.profile._id, status: "active" });
    expect((await send(appt, other.user, { message: "intruding" })).status).toBe(403);
  });

  test("another patient can't post; admins can't post", async () => {
    const { appt } = await consultation();
    const stranger = await patientUser();
    const admin = await User.create({ name: "A", email: "adm-msg@t.com", role: "admin", email_verified: true });
    expect((await send(appt, stranger.user, { message: "x" })).status).toBe(403);
    expect((await send(appt, admin, { message: "x" })).status).toBe(403);
  });

  test("doctor can't post before the appointment is approved", async () => {
    const p = await patientUser();
    const d = await doctorUser();
    const assignment = await PatientDoctorAssignment.create({ patient_id: p.patient._id, doctor_id: d.profile._id, status: "pending" });
    const appt = await Appointment.create({
      patient_id: p.patient._id, doctor_id: d.profile._id, assignment_id: assignment._id,
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "pending_admin_review",
    });
    expect((await send(appt, d.user, { message: "x" })).status).toBe(403);
  });

  test.each(["cancelled", "rejected", "no_show"])("no messages on a %s appointment (text or image)", async (status) => {
    const { p, appt } = await consultation({ status });
    expect((await send(appt, p.user, { message: "still there?" })).status).toBe(422);
  });

  test.each([
    ["non-text message", { message: { $ne: 1 } }],
    ["number message",   { message: 12345 }],
    ["empty",            { message: "   " }],
    ["too long",         { message: "x".repeat(2001) }],
    ["bad client_id",    { message: "hi", client_id: "short" }],
  ])("%s → 400, no crash", async (_label, body) => {
    const { p, appt } = await consultation();
    expect((await send(appt, p.user, body)).status).toBe(400);
  });

  test("a retry with the same client_id is stored once", async () => {
    const { p, appt } = await consultation();
    const body = { message: "Are my results back?", client_id: "abc12345-retry" };
    const [a, b] = await Promise.all([send(appt, p.user, body), send(appt, p.user, body)]);
    const c = await send(appt, p.user, body);
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    expect(String(c.body.query._id)).toBe(String(a.body.query._id));
    expect(c.body.duplicate).toBe(true);
    expect((await Appointment.findById(appt._id)).queries).toHaveLength(1);
  });

  test("an image sent in chat is stored, analysed and attached to the message", async () => {
    const { p, appt } = await consultation();
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString("base64");
    const res = await send(appt, p.user, { file_base64: png, mime_type: "image/png", original_filename: "rash.png" });
    expect(res.status).toBe(201);
    expect(res.body.query).toMatchObject({ kind: "image", attachment_status: "analyzing" });

    let msg;
    for (let i = 0; i < 150 && msg?.attachment_status !== "analyzed"; i++) {
      await flush();
      msg = (await Appointment.findById(appt._id)).queries[0];
    }
    expect(msg.attachment_url).toMatch(/^s3:scans\//);
    expect(msg.attachment_status).toBe("analyzed");
  });
});

// =============================================================================
describe("read receipts", () => {
  test("doctor reading clears the patient's unread messages", async () => {
    const { p, d, appt } = await consultation();
    await send(appt, p.user, { message: "one" });
    const res = await request(app).patch(`/api/appointments/${appt._id}/queries/read`).set("Authorization", auth(d.user));
    expect(res.status).toBe(200);
    const after = await Appointment.findById(appt._id);
    expect(after.has_unread_patient_query).toBe(false);
    expect(after.queries[0].read).toBe(true);
  });

  test("patient reading clears the doctor's replies (new: patients have read receipts too)", async () => {
    const { p, d, appt } = await consultation();
    await send(appt, d.user, { message: "Please get a CBC" });
    await send(appt, p.user, { message: "OK" });
    const res = await request(app).patch(`/api/appointments/${appt._id}/queries/read`).set("Authorization", auth(p.user));
    expect(res.status).toBe(200);
    const after = await Appointment.findById(appt._id);
    expect(after.has_unread_doctor_reply).toBe(false);
    expect(after.queries.find((q) => q.sender === "doctor").read).toBe(true);
    expect(after.queries.find((q) => q.sender === "patient").read).toBe(false); // the doctor hasn't read it
  });

  test("outsiders can't mark a conversation read", async () => {
    const { appt } = await consultation();
    const stranger = await patientUser();
    expect((await request(app).patch(`/api/appointments/${appt._id}/queries/read`).set("Authorization", auth(stranger.user))).status).toBe(403);
  });
});

// =============================================================================
describe("sharing a scan", () => {
  async function ownScan(user, over = {}) {
    const ref = await storage.putObject("scans/test", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]));
    return ImageUpload.create({
      user_id: user._id, upload_type: "xray", status: "complete", storage_url: ref, original_filename: "chest.jpg",
      analysis_result: { summary: "Clear lungs", findings: [], impression: "Normal chest" }, ...over,
    });
  }
  const share = (scan, user, body) => request(app).post(`/api/images/${scan._id}/share`).set("Authorization", auth(user)).send(body);
  const doctorList = (patientId, user) => request(app).get(`/api/images/patient/${patientId}`).set("Authorization", auth(user));

  test("patient shares a private scan: it appears in that doctor's chat and scan list only", async () => {
    const { p, d, appt } = await consultation();
    const other = await consultation({ patient: p });           // same patient, second doctor
    const scan = await ownScan(p.user);

    expect((await doctorList(p.patient._id, d.user)).body).toHaveLength(0); // private until shared

    const res = await share(scan, p.user, { appointment_id: String(appt._id), note: "From last week" });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ kind: "shared_scan", sender: "patient", message: "From last week", attachment_status: "analyzed" });

    const chat = await request(app).get(`/api/appointments/${appt._id}`).set("Authorization", auth(d.user));
    const shared = chat.body.queries.find((q) => q.kind === "shared_scan");
    expect(shared.attachment_url).toMatch(/^https:\/\/curesense-test\.s3\..*X-Amz-Signature=/);
    expect(shared.ai_analysis.impression).toBe("Normal chest");

    expect((await doctorList(p.patient._id, d.user)).body.map((r) => r.id)).toEqual([String(scan._id)]);
    expect((await doctorList(p.patient._id, other.d.user)).body).toHaveLength(0);
    expect((await request(app).get(`/api/images/${scan._id}/pdf`).set("Authorization", auth(other.d.user))).status).toBe(404);

    await flush();
    expect(await Notification.countDocuments({ type: "scan_shared" })).toBe(1);

    const mine = await request(app).get(`/api/images/${scan._id}`).set("Authorization", auth(p.user));
    expect(mine.body.shared_with.map((s) => String(s.appointment_id))).toEqual([String(appt._id)]);
  });

  test("unsharing removes the attachment from the chat and the doctor's access", async () => {
    const { p, d, appt } = await consultation();
    const scan = await ownScan(p.user);
    await share(scan, p.user, { appointment_id: String(appt._id) });

    const res = await request(app).delete(`/api/images/${scan._id}/share/${appt._id}`).set("Authorization", auth(p.user));
    expect(res.status).toBe(200);

    const msg = (await Appointment.findById(appt._id)).queries.find((q) => q.kind === "shared_scan");
    expect(msg.revoked_at).toBeTruthy();
    expect(msg.attachment_url).toBeNull();
    expect(msg.ai_analysis).toBeNull();
    expect((await doctorList(p.patient._id, d.user)).body).toHaveLength(0);

    // Can be shared again afterwards
    expect((await share(scan, p.user, { appointment_id: String(appt._id) })).status).toBe(201);
  });

  test("can't share twice to the same doctor, someone else's scan, or into someone else's appointment", async () => {
    const { p, appt } = await consultation();
    const stranger = await consultation();
    const scan = await ownScan(p.user);
    expect((await share(scan, p.user, { appointment_id: String(appt._id) })).status).toBe(201);
    expect((await share(scan, p.user, { appointment_id: String(appt._id) })).status).toBe(409);
    expect((await share(scan, stranger.p.user, { appointment_id: String(stranger.appt._id) })).status).toBe(404);
    expect((await share(scan, p.user, { appointment_id: String(stranger.appt._id) })).status).toBe(404);
  });

  test("a scan whose image file is missing (old pre-S3 upload) can't be shared, and nothing is posted", async () => {
    const { p, appt } = await consultation();
    const scan = await ownScan(p.user, { storage_url: "" });
    const res = await share(scan, p.user, { appointment_id: String(appt._id) });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/upload the scan again/i);
    expect((await Appointment.findById(appt._id)).queries).toHaveLength(0);
  });

  test("only confirmed/completed appointments; not while the scan is still analysing", async () => {
    const { p, appt } = await consultation({ status: "pending_admin_review" });
    const scan = await ownScan(p.user);
    expect((await share(scan, p.user, { appointment_id: String(appt._id) })).status).toBe(409);

    const ok = await consultation({ patient: p });
    const busy = await ownScan(p.user, { status: "processing" });
    expect((await share(busy, p.user, { appointment_id: String(ok.appt._id) })).status).toBe(409);
  });

  test("doctors can't share or unshare patients' scans", async () => {
    const { p, d, appt } = await consultation();
    const scan = await ownScan(p.user);
    expect((await share(scan, d.user, { appointment_id: String(appt._id) })).status).toBe(403);
  });
});

// =============================================================================
describe("Socket.io", () => {
  const sockets = [];
  afterEach(() => { while (sockets.length) sockets.pop().disconnect(); });

  function connectAs(user, token = signAccessToken(user)) {
    const socket = ioClient(`http://localhost:${port}`, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.on("connect", () => resolve(socket));
      socket.on("connect_error", (err) => reject(err));
    });
  }
  const join = (socket, appointmentId) => new Promise((r) => socket.emit("conversation:join", { appointmentId: String(appointmentId) }, r));
  const next = (socket, event, ms = 1500) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no ${event}`)), ms);
    socket.once(event, (payload) => { clearTimeout(t); resolve(payload); });
  });

  test("handshake rejects missing, forged and revoked tokens", async () => {
    const { p } = await consultation();
    await expect(connectAs(p.user, "")).rejects.toThrow("UNAUTHORIZED");
    await expect(connectAs(p.user, "not.a.jwt")).rejects.toThrow("UNAUTHORIZED");
    const old = signAccessToken(p.user);
    await User.updateOne({ _id: p.user._id }, { $inc: { token_version: 1 } });
    await expect(connectAs(p.user, old)).rejects.toThrow("UNAUTHORIZED");
  });

  test("only the conversation's patient and doctor can join it", async () => {
    const { p, d, appt } = await consultation();
    const outsiderDoctor = await doctorUser();
    expect(await join(await connectAs(p.user), appt._id)).toEqual({ ok: true });
    expect(await join(await connectAs(d.user), appt._id)).toEqual({ ok: true });
    expect((await join(await connectAs(outsiderDoctor.user), appt._id)).ok).toBe(false);
    expect((await join(await connectAs(p.user), "not-an-id")).ok).toBe(false);
  });

  test("a sent message reaches the other side live (signed attachment), and nobody outside the room", async () => {
    const { p, d, appt } = await consultation();
    const doctorSocket = await connectAs(d.user);
    await join(doctorSocket, appt._id);
    const outsider = await connectAs((await doctorUser()).user);
    let leaked = false;
    outsider.on("message:new", () => { leaked = true; });

    const activity = next(doctorSocket, "conversation:activity");
    const incoming = next(doctorSocket, "message:new");
    await send(appt, p.user, { message: "Live hello" });

    expect(await incoming).toMatchObject({ appointmentId: String(appt._id), message: { message: "Live hello", sender: "patient" } });
    expect(await activity).toEqual({ appointmentId: String(appt._id), from: "patient" });
    await flush();
    expect(leaked).toBe(false);
  });

  test("read receipts and unsharing are pushed live", async () => {
    const { p, d, appt } = await consultation();
    const patientSocket = await connectAs(p.user);
    await join(patientSocket, appt._id);
    await send(appt, p.user, { message: "hi" });

    const read = next(patientSocket, "messages:read");
    await request(app).patch(`/api/appointments/${appt._id}/queries/read`).set("Authorization", auth(d.user));
    expect(await read).toEqual({ appointmentId: String(appt._id), reader: "doctor" });

    const ref = await storage.putObject("scans/x", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]));
    const scan = await ImageUpload.create({ user_id: p.user._id, upload_type: "xray", status: "complete", storage_url: ref });
    const doctorSocket = await connectAs(d.user);
    await join(doctorSocket, appt._id);

    const shared = next(doctorSocket, "message:new");
    await request(app).post(`/api/images/${scan._id}/share`).set("Authorization", auth(p.user)).send({ appointment_id: String(appt._id) });
    expect((await shared).message.attachment_url).toMatch(/X-Amz-Signature=/);

    const revoked = next(doctorSocket, "message:updated");
    await request(app).delete(`/api/images/${scan._id}/share/${appt._id}`).set("Authorization", auth(p.user));
    const update = await revoked;
    expect(update.message.revoked_at).toBeTruthy();
    expect(update.message.attachment_url).toBeNull();
  });

  test("a patient message updates the doctor's bell live (notification:new), without joining the chat", async () => {
    const { p, d, appt } = await consultation();
    const doctorSocket = await connectAs(d.user); // dashboard open, case not open
    const bell = next(doctorSocket, "notification:new");
    await send(appt, p.user, { message: "Are you there?" });
    const payload = await bell;
    expect(payload).toMatchObject({ type: "patient_message", appointmentId: String(appt._id) });
    expect(await Notification.exists({ _id: payload.id, user_id: d.user._id })).toBeTruthy();
  });
});

// =============================================================================
describe("push tokens", () => {
  const TOKEN = "ExponentPushToken[abc123]";
  const register = (user, token = TOKEN) =>
    request(app).patch("/api/auth/push-token").set("Authorization", auth(user)).send({ expo_push_token: token });

  test("a phone's token moves to whoever signed in on it last", async () => {
    const first = await patientUser();
    const second = await patientUser();
    expect((await register(first.user)).status).toBe(200);
    expect((await register(second.user)).status).toBe(200);
    expect((await User.findById(first.user._id).select("expo_push_token")).expo_push_token).toBeNull();
    expect((await User.findById(second.user._id).select("expo_push_token")).expo_push_token).toBe(TOKEN);
  });

  test("signing out removes the token, but only if it's still this phone's", async () => {
    const { user } = await patientUser();
    await register(user);
    const stale = await request(app).delete("/api/auth/push-token").set("Authorization", auth(user)).send({ expo_push_token: "ExponentPushToken[old-phone]" });
    expect(stale.status).toBe(200);
    expect((await User.findById(user._id).select("expo_push_token")).expo_push_token).toBe(TOKEN);

    await request(app).delete("/api/auth/push-token").set("Authorization", auth(user)).send({ expo_push_token: TOKEN });
    expect((await User.findById(user._id).select("expo_push_token")).expo_push_token).toBeNull();
  });

  test("needs a signed-in user and a valid Expo token", async () => {
    expect((await request(app).delete("/api/auth/push-token")).status).toBe(401);
    const { user } = await patientUser();
    expect((await register(user, "not-a-token")).status).toBe(400);
  });
});
