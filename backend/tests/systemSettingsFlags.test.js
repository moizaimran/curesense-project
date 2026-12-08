// =============================================================================
// Backend/tests/systemSettingsFlags.test.js
//
// Coverage: system-level email toggle flags in the Settings singleton
//
//  · doctorApprovalEmails = false  → registration, approval, and rejection
//    emails are suppressed (no calls to sendDoctorRegistrationEmail,
//    sendDoctorApprovalEmail, sendDoctorRejectionEmail)
//  · doctorApprovalEmails missing  → fail-open: emails ARE sent
//  · systemAlerts = false          → emailAdmins() returns 0, no email sent
//  · systemAlerts missing          → fail-open: emailAdmins() sends normally
//  · DB error reading settings     → fail-open (treat as enabled)
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

// ── Mock email service before any require("../app") ──────────────────────────
jest.mock("../services/emailService", () => ({
  sendVerificationLinkEmail:   jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLinkEmail:  jest.fn().mockResolvedValue(undefined),
  sendDoctorRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendDoctorApprovalEmail:     jest.fn().mockResolvedValue(undefined),
  sendDoctorRejectionEmail:    jest.fn().mockResolvedValue(undefined),
  sendNotificationEmail:       jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/pmdcService", () => ({
  verifyDoctor: jest.fn().mockResolvedValue({
    pmdc_found: false, confidence: 0, decision: "flagged", breakdown: {}, message: "mocked",
  }),
}));

jest.mock("../services/textractService", () => ({
  extractCnicFields: jest.fn().mockResolvedValue({
    name: "DR TEST", father_name: "FATHER", cnic_number: "12345-6789012-3",
    expiry_date: "31-12-2030",
    confidence: { name: 1, father_name: 1, cnic_number: 1, expiry_date: 1 },
  }),
}));

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

// ── Imports ───────────────────────────────────────────────────────────────────
const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app          = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const Settings     = require("../models/Settings");
const User         = require("../models/User");
const DoctorProfile = require("../models/DoctorProfile");
const DoctorAvailability = require("../models/DoctorAvailability");
const emailService = require("../services/emailService");
const { emailAdmins } = require("../services/notifyService");
const s3           = require("./s3Mock");

// ── Helpers ───────────────────────────────────────────────────────────────────
const makeToken = (userId) =>
  jwt.sign({ sub: String(userId), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

// Allow fire-and-forget email chains to settle
const flush = () => new Promise((r) => setTimeout(r, 300));

// Valid doctor registration body (matches what the web UI sends)
const BASE_BODY = {
  firstName:               "Flag",
  lastName:                "Test",
  name_as_per_cnic:        "Flag Test",
  father_name_as_per_cnic: "Father Name",
  email:                   "flagtest@example.com",
  phone:                   "0300-1234567",
  password:                "password1",
  confirmPassword:         "password1",
  pmdc_number:             "PMDC-FLAG-001",
  specialty:               "Cardiologist",
  gender:                  "male",
  city:                    "Islamabad",
  cnic_image_url:
    "https://curesense-test.s3.ap-southeast-2.amazonaws.com/doctor-registrations/cnic/flag.jpg?X-Amz-Signature=x",
};

let seq = 0;

async function createAdmin(tag = "") {
  seq += 1;
  const id = new mongoose.Types.ObjectId();
  const user = await User.create({
    _id: id, name: "Admin", email: `admin${seq}${tag}@flagtest.com`,
    role: "admin", provider_uid: id.toString(),
  });
  return { user, token: makeToken(user._id) };
}

async function createPendingDoctor(tag = "") {
  seq += 1;
  const uid = new mongoose.Types.ObjectId();
  const user = await User.create({
    _id: uid, name: "Dr Flag", email: `drflag${seq}${tag}@flagtest.com`,
    role: "doctor", provider_uid: uid.toString(),
  });
  const profile = await DoctorProfile.create({
    user_id: uid, pmdc_number: `FLAG-${seq}${tag}`,
    name_as_per_cnic: "Dr Flag", father_name_as_per_cnic: "F",
    specialty: "Cardiologist", gender: "male",
    location: { city: "Lahore" },
    contact: { phone: "0300", email: `drflag${seq}${tag}@flagtest.com` },
    status: "pending",
  });
  await DoctorAvailability.create({ doctor_id: profile._id });
  return { user, profile, token: makeToken(uid) };
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────
beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => {
  await clearDatabase();
  jest.clearAllMocks();
  s3.reset();
});

// =============================================================================
// 1. doctorApprovalEmails = false
// =============================================================================
describe("doctorApprovalEmails = false", () => {
  beforeEach(async () => {
    await Settings.create({ _key: "singleton", doctorApprovalEmails: false });
    // Seed the CNIC file that the registration flow expects to move
    s3.objects.set("doctor-registrations/cnic/flag.jpg", {
      body: Buffer.from("cnic"), contentType: "image/jpeg",
    });
  });

  test("registration does not send sendDoctorRegistrationEmail", async () => {
    const res = await request(app).post("/api/doctors/register").send(BASE_BODY);
    expect(res.status).toBe(201);
    await flush();
    expect(emailService.sendDoctorRegistrationEmail).not.toHaveBeenCalled();
  });

  test("admin approval does not send sendDoctorApprovalEmail", async () => {
    const { token: adminToken } = await createAdmin("ap");
    const { profile } = await createPendingDoctor("ap");
    await request(app)
      .patch(`/api/doctors/admin/${profile._id}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approve" });
    await flush();
    expect(emailService.sendDoctorApprovalEmail).not.toHaveBeenCalled();
  });

  test("admin rejection does not send sendDoctorRejectionEmail", async () => {
    const { token: adminToken } = await createAdmin("rj");
    const { profile } = await createPendingDoctor("rj");
    await request(app)
      .patch(`/api/doctors/admin/${profile._id}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "reject", rejection_reason: "PMDC not verifiable" });
    await flush();
    expect(emailService.sendDoctorRejectionEmail).not.toHaveBeenCalled();
  });
});

// =============================================================================
// 2. doctorApprovalEmails missing (fail-open) — emails should still be sent
// =============================================================================
describe("doctorApprovalEmails absent — fail-open sends emails", () => {
  beforeEach(async () => {
    // No Settings doc at all — getSettingFlag() must default to true
    s3.objects.set("doctor-registrations/cnic/flag.jpg", {
      body: Buffer.from("cnic"), contentType: "image/jpeg",
    });
  });

  test("registration sends sendDoctorRegistrationEmail when settings absent", async () => {
    const res = await request(app).post("/api/doctors/register").send(BASE_BODY);
    expect(res.status).toBe(201);
    await flush();
    expect(emailService.sendDoctorRegistrationEmail).toHaveBeenCalledTimes(1);
  });

  test("admin approval sends sendDoctorApprovalEmail when settings absent", async () => {
    const { token: adminToken } = await createAdmin("da");
    const { profile } = await createPendingDoctor("da");
    await request(app)
      .patch(`/api/doctors/admin/${profile._id}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approve" });
    await flush();
    expect(emailService.sendDoctorApprovalEmail).toHaveBeenCalledTimes(1);
  });

  test("admin rejection sends sendDoctorRejectionEmail when settings absent", async () => {
    const { token: adminToken } = await createAdmin("dr");
    const { profile } = await createPendingDoctor("dr");
    await request(app)
      .patch(`/api/doctors/admin/${profile._id}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "reject", rejection_reason: "Docs missing" });
    await flush();
    expect(emailService.sendDoctorRejectionEmail).toHaveBeenCalledTimes(1);
  });
});

// =============================================================================
// 3. systemAlerts = false
// =============================================================================
describe("systemAlerts = false", () => {
  test("emailAdmins returns 0 and sends no emails", async () => {
    await Settings.create({ _key: "singleton", systemAlerts: false });
    await createAdmin("sa");  // an admin exists in the DB

    const count = await emailAdmins("appointment_updates", { subject: "Alert", lines: ["something"] });
    await flush();

    expect(count).toBe(0);
    expect(emailService.sendNotificationEmail).not.toHaveBeenCalled();
  });
});

// =============================================================================
// 4. systemAlerts absent (fail-open) — emails should still be sent
// =============================================================================
describe("systemAlerts absent — fail-open sends emails", () => {
  test("emailAdmins sends to all admins when settings absent", async () => {
    const { user: admin1 } = await createAdmin("s1");
    const { user: admin2 } = await createAdmin("s2");

    const count = await emailAdmins("appointment_updates", { subject: "Alert", lines: ["x"] });
    await flush();

    expect(count).toBe(2);
    const recipients = emailService.sendNotificationEmail.mock.calls.map((c) => c[0]).sort();
    expect(recipients).toEqual([admin1.email, admin2.email].sort());
  });

  test("emailAdmins respects admin's own notification_prefs", async () => {
    const { user: admin } = await createAdmin("pref");
    // This admin has opted out of appointment_updates
    await User.updateOne(
      { _id: admin._id },
      { $set: { "notification_prefs.email.appointment_updates": false } }
    );

    const count = await emailAdmins("appointment_updates", { subject: "Alert", lines: ["x"] });
    await flush();

    expect(count).toBe(0);
    expect(emailService.sendNotificationEmail).not.toHaveBeenCalled();
  });
});

// =============================================================================
// 5. DB error reading settings → fail-open
// =============================================================================
describe("DB error reading settings — fail-open", () => {
  test("doctorApprovalEmails: DB error → registration email is still sent", async () => {
    // Temporarily break Settings.findOne so getSettingFlag() throws
    const spy = jest
      .spyOn(Settings, "findOne")
      .mockReturnValueOnce({ select: () => ({ lean: () => Promise.reject(new Error("DB timeout")) }) });

    s3.objects.set("doctor-registrations/cnic/flag.jpg", {
      body: Buffer.from("cnic"), contentType: "image/jpeg",
    });
    const res = await request(app).post("/api/doctors/register").send(BASE_BODY);
    expect(res.status).toBe(201);
    await flush();

    expect(emailService.sendDoctorRegistrationEmail).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  test("systemAlerts: DB error → emailAdmins still sends", async () => {
    const { user: admin } = await createAdmin("dberr");

    const spy = jest
      .spyOn(Settings, "findOne")
      .mockReturnValueOnce({ select: () => ({ lean: () => Promise.reject(new Error("DB timeout")) }) });

    const count = await emailAdmins("appointment_updates", { subject: "Alert", lines: ["x"] });
    await flush();

    expect(count).toBe(1);
    expect(emailService.sendNotificationEmail).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
