// =============================================================================
// Backend/tests/safepayWebhook.test.js
//
// Tests for the Safepay webhook handler and safepay controller paths.
// Exercises previously uncovered paymentService lines 315-341 and
// paymentController lines 11, 16, 22-24.
//
// The safepay config module is mocked so tests control SAFEPAY_SECRET without
// resetting the module registry (which would break the global MongoDB setup).
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

const crypto = require("crypto");

// ── Mock safepay config before requiring app ──────────────────────────────────
let mockSecret = "";
const mockSafepay = {
  get SAFEPAY_SECRET() { return mockSecret; },
  get SAFEPAY_ENV()    { return "sandbox"; },
  verifySignature(rawBody, signature) {
    if (!mockSecret || !signature || !rawBody) return false;
    const expected = crypto.createHmac("sha256", mockSecret).update(rawBody).digest("hex");
    try { return require("crypto").timingSafeEqual(Buffer.from(signature), Buffer.from(expected)); }
    catch { return false; }
  },
  createTracker: jest.fn().mockRejectedValue(new Error("createTracker not mocked")),
  checkoutUrl:   jest.fn().mockReturnValue("https://checkout.example.com"),
};
jest.mock("../config/safepay", () => mockSafepay);

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User        = require("../models/User");
const Patient     = require("../models/Patient");
const DoctorProfile = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment = require("../models/Appointment");

beforeAll(() => connect());
afterAll(() => closeDatabase());
afterEach(async () => {
  await clearDatabase();
  mockSecret = "";
  jest.clearAllMocks();
});

const auth = (id) =>
  `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;

async function makePatientUser(suffix) {
  const uid = new mongoose.Types.ObjectId();
  const patient = await Patient.create({ name: "P", contact: { email: `wp${suffix}@t.com` } });
  const user = await User.create({
    _id: uid, name: "P", email: `wp${suffix}@t.com`,
    role: "patient", patient_id: patient._id, provider_uid: uid.toString(),
  });
  return { user, patient };
}

function sign(rawBody, secret) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

// ── Safepay checkout session endpoint (501 when not configured) ───────────────

describe("POST /api/appointments/:id/payment/safepay", () => {
  test("returns 501 when SAFEPAY_SECRET is not configured", async () => {
    mockSecret = ""; // not configured
    const { user } = await makePatientUser("s1");
    const fakeId = new mongoose.Types.ObjectId();
    const res = await request(app)
      .post(`/api/appointments/${fakeId}/payment/safepay`)
      .set("Authorization", auth(user._id))
      .send({});
    // 501 from service when SAFEPAY_SECRET not set
    expect(res.status).toBe(501);
  });
});

// ── Safepay verify endpoint (501 when not configured) ────────────────────────

describe("GET /api/appointments/:id/payment/safepay/status", () => {
  test("returns 501 when SAFEPAY_SECRET is not configured", async () => {
    mockSecret = "";
    const { user } = await makePatientUser("s2");
    const fakeId = new mongoose.Types.ObjectId();
    const res = await request(app)
      .get(`/api/appointments/${fakeId}/payment/safepay/status`)
      .set("Authorization", auth(user._id));
    expect(res.status).toBe(501);
  });
});

// ── Safepay webhook handler ───────────────────────────────────────────────────

describe("POST /api/payments/safepay/webhook", () => {
  test("rejects request with missing signature — 401", async () => {
    const body = JSON.stringify({ type: "payment:created", data: {} });
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .send(body);
    expect(res.status).toBe(401);
  });

  test("rejects request with wrong signature — 401", async () => {
    mockSecret = "real-secret";
    const body = JSON.stringify({ type: "payment:created", data: {} });
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", "wrong-sig")
      .send(body);
    expect(res.status).toBe(401);
  });

  test("ignores non-payment:created events when signature is valid", async () => {
    mockSecret = "wh-secret-ignore";
    const body = JSON.stringify({ type: "refund:created", data: {} });
    const sig = sign(Buffer.from(body), mockSecret);
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", sig)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe(true);
  });

  test("ignores payment:created when tracker state is not PAID", async () => {
    mockSecret = "wh-secret-state";
    const body = JSON.stringify({
      type: "payment:created",
      data: { tracker: { token: "tok-xyz", state: "PENDING" } },
    });
    const sig = sign(Buffer.from(body), mockSecret);
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", sig)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe(true);
  });

  test("marks appointment paid on valid PAID event", async () => {
    mockSecret = "wh-secret-paid";

    const { patient } = await makePatientUser("wh1");
    const duid = new mongoose.Types.ObjectId();
    await User.create({ _id: duid, name: "Dr", email: "drwh@t.com", role: "doctor", provider_uid: duid.toString() });
    const doc = await DoctorProfile.create({
      user_id: duid, pmdc_number: "WH-1", name_as_per_cnic: "DR WH", father_name_as_per_cnic: "F",
      specialty: "GP", gender: "male", location: { city: "Lahore" },
      contact: { phone: "0300", email: "drwh@t.com" }, status: "verified",
    });
    const asgn = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doc._id });
    const appt = await Appointment.create({
      patient_id: patient._id,
      doctor_id: doc._id,
      assignment_id: asgn._id,
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" },
      payment: { required: true, amount: 1500, gateway_ref: "tok-paid-123", status: "unpaid", method: "card" },
    });

    const body = JSON.stringify({
      type: "payment:created",
      data: {
        tracker: { token: "tok-paid-123", state: "PAID" },
        transaction: { card: { scheme: "Visa", last_four: "4242" } },
      },
    });
    const sig = sign(Buffer.from(body), mockSecret);
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", sig)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const updated = await Appointment.findById(appt._id);
    expect(updated.payment.status).toBe("paid");
    expect(updated.payment.card_brand).toBe("Visa");
    expect(updated.payment.card_last4).toBe("4242");
  });

  test("returns 404 when webhook tracker has no matching appointment", async () => {
    mockSecret = "wh-secret-404";
    const body = JSON.stringify({
      type: "payment:created",
      data: { tracker: { token: "tok-nonexistent", state: "PAID" } },
    });
    const sig = sign(Buffer.from(body), mockSecret);
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", sig)
      .send(body);
    expect(res.status).toBe(404);
  });

  test("returns 200 already_paid when appointment was already marked paid", async () => {
    mockSecret = "wh-secret-dup";

    const { patient } = await makePatientUser("wh2");
    const duid2 = new mongoose.Types.ObjectId();
    await User.create({ _id: duid2, name: "Dr2", email: "drwh2@t.com", role: "doctor", provider_uid: duid2.toString() });
    const doc2 = await DoctorProfile.create({
      user_id: duid2, pmdc_number: "WH-2", name_as_per_cnic: "DR2", father_name_as_per_cnic: "F",
      specialty: "GP", gender: "male", location: { city: "Lahore" },
      contact: { phone: "0300", email: "drwh2@t.com" }, status: "verified",
    });
    const asgn2 = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doc2._id });
    await Appointment.create({
      patient_id: patient._id,
      doctor_id: doc2._id,
      assignment_id: asgn2._id,
      requested_slot: { date: "2027-01-05", start_time: "09:00", end_time: "09:30" },
      payment: { required: true, amount: 1000, gateway_ref: "tok-already-paid", status: "paid", method: "card" },
    });

    const body = JSON.stringify({
      type: "payment:created",
      data: { tracker: { token: "tok-already-paid", state: "PAID" } },
    });
    const sig = sign(Buffer.from(body), mockSecret);
    const res = await request(app)
      .post("/api/payments/safepay/webhook")
      .set("Content-Type", "application/json")
      .set("x-sfpy-signature", sig)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body.already_paid).toBe(true);
  });
});
