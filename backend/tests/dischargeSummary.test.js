// =============================================================================
// Backend/tests/dischargeSummary.test.js
//
// Tests for the discharge summary feature:
//   - dischargeSummaryService (generateAndSave, getPatientHistory, getForAppointment)
//   - GET /api/appointments/:id/discharge-summary (access control)
//   - POST /api/appointments/:id/complete triggers async generation
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

jest.mock("openai", () => ({ OpenAI: jest.fn() }));
const { OpenAI } = require("openai");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const DoctorAvailability      = require("../models/DoctorAvailability");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");
const DischargeSummary        = require("../models/DischargeSummary");
const Prescription            = require("../models/Prescription");
const Report                  = require("../models/Report");
const Session                 = require("../models/Session");

// ── Jest setup ────────────────────────────────────────────────────────────────

beforeAll(() => connect());
afterEach(async () => {
  jest.resetAllMocks();
  await clearDatabase();
});
afterAll(() => closeDatabase());

// ── Helpers ───────────────────────────────────────────────────────────────────

const makeToken = (userId) =>
  jwt.sign({ sub: String(userId), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

async function buildScenario(opts = {}) {
  const { status = "confirmed" } = opts;

  const patUid = new mongoose.Types.ObjectId();
  const patientUser = await User.create({
    _id: patUid, name: "Discharge Patient", email: "dischargepat@test.com",
    role: "patient", provider_uid: patUid.toString(),
  });
  const patient = await Patient.create({
    name: "Discharge Patient",
    dob: new Date("1990-01-01"),
    gender: "male",
    contact: { email: "dischargepat@test.com" },
  });
  await User.updateOne({ _id: patientUser._id }, { $set: { patient_id: patient._id } });

  const docUid = new mongoose.Types.ObjectId();
  const doctorUser = await User.create({
    _id: docUid, name: "Dr Discharge", email: "drdischarge@test.com",
    role: "doctor", provider_uid: docUid.toString(),
  });
  const doctorProfile = await DoctorProfile.create({
    user_id:                 doctorUser._id,
    pmdc_number:             "PMDC-DSC-001",
    name_as_per_cnic:        "Dr Discharge",
    father_name_as_per_cnic: "Father Discharge",
    specialty:               "General Medicine",
    gender:                  "male",
    location:                { city: "Karachi" },
    contact:                 { phone: "0300-9999999", email: "drdischarge@test.com" },
    consultation_fee:        1000,
    status:                  "verified",
  });
  await DoctorAvailability.create({ doctor_id: doctorProfile._id });
  const assignment = await PatientDoctorAssignment.create({
    patient_id: patient._id,
    doctor_id:  doctorProfile._id,
    status:     "active",
  });
  const appt = await Appointment.create({
    patient_id:     patient._id,
    doctor_id:      doctorProfile._id,
    assignment_id:  assignment._id,
    requested_slot: { date: "2027-06-15", start_time: "09:00", end_time: "09:30" },
    status,
  });

  const patToken = makeToken(patientUser._id);
  const docToken = makeToken(doctorUser._id);

  return { patientUser, patient, doctorUser, doctorProfile, appt, patToken, docToken };
}

// ═══════════════════════════════════════════════════════════════════════════════
// Part 1 — dischargeSummaryService unit tests
// ═══════════════════════════════════════════════════════════════════════════════

const svc = require("../services/dischargeSummaryService");

describe("dischargeSummaryService.generateAndSave", () => {
  test("logs and returns when appointment not found", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await svc.generateAndSave(new mongoose.Types.ObjectId().toString());
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("[discharge] appointment")
    );
    spy.mockRestore();
  });

  test("logs warning and returns when no patientComplaintSummary", async () => {
    const { appt } = await buildScenario({ status: "completed" });
    const spy = jest.spyOn(console, "warn").mockImplementation(() => {});
    // No session_id on the appointment → no report → no complaint summary → no feedback
    await svc.generateAndSave(appt._id.toString());
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("[discharge] no complaint or feedback")
    );
    spy.mockRestore();
    const count = await DischargeSummary.countDocuments();
    expect(count).toBe(0);
  });

  test("saves summary when AI call succeeds", async () => {
    const { appt, patient, doctorProfile } = await buildScenario({ status: "completed" });

    // Wire up session + report
    const session = await Session.create({
      patient_id:   patient._id,
      session_name: "Test cold",
      status:       "completed",
      transcript:   [],
    });
    await Appointment.findByIdAndUpdate(appt._id, { session_id: session._id });
    await Report.create({
      session_id:  session._id,
      patient_id:  patient._id,
      doctor_report: { patientComplaintSummary: "Patient had fever and cough for 3 days." },
    });

    // Mock OpenAI to return a successful response
    const mockCreate = jest.fn().mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ summary: "AI generated summary." }) } }],
    });
    OpenAI.mockImplementationOnce(() => ({ chat: { completions: { create: mockCreate } } }));
    process.env.OPENAI_API_KEY = "test-key-for-jest";

    await svc.generateAndSave(appt._id.toString());

    delete process.env.OPENAI_API_KEY;

    const doc = await DischargeSummary.findOne({ appointment_id: appt._id });
    expect(doc).not.toBeNull();
    expect(doc.summary).toBe("AI generated summary.");
    expect(doc.patient_id.toString()).toBe(patient._id.toString());
    expect(doc.doctor_id.toString()).toBe(doctorProfile._id.toString());
    expect(doc.source_snapshot.session_name).toBe("Test cold");
  });

  test("saves fallback summary when AI call fails", async () => {
    const { appt, patient, doctorProfile } = await buildScenario({ status: "completed" });

    const session = await Session.create({
      patient_id: patient._id, session_name: "Stomach ache", status: "completed", transcript: [],
    });
    await Appointment.findByIdAndUpdate(appt._id, { session_id: session._id });
    await Report.create({
      session_id: session._id, patient_id: patient._id,
      doctor_report: { patientComplaintSummary: "Patient had severe stomach pain." },
    });
    await Prescription.create({
      appointment_id: appt._id,
      patient_id:     patient._id,
      doctor_id:      doctorProfile._id,
      issued_by:      doctorProfile.user_id,
      rx_number:      "RX-001", version: 1, status: "active",
      items: [{ medicine: "Omeprazole", strength: "20mg", dose: "1+0+0", duration: "7 days" }],
      snapshot: { doctor: {}, patient: {} },
    });

    // No OPENAI_API_KEY in test env → service falls back to template
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});

    await svc.generateAndSave(appt._id.toString());

    spy.mockRestore();
    const doc = await DischargeSummary.findOne({ appointment_id: appt._id });
    expect(doc).not.toBeNull();
    expect(doc.summary).toContain("Patient presented with:");
    expect(doc.summary).toContain("Omeprazole"); // fallback includes prescribed drug
  });

  test("saves fallback summary without prescription", async () => {
    const { appt, patient } = await buildScenario({ status: "completed" });
    const session = await Session.create({
      patient_id: patient._id, session_name: "Headache", status: "completed", transcript: [],
    });
    await Appointment.findByIdAndUpdate(appt._id, { session_id: session._id });
    await Report.create({
      session_id: session._id, patient_id: patient._id,
      doctor_report: { patientComplaintSummary: "Patient had headache." },
    });

    // No OPENAI_API_KEY in test env → service falls back to template
    jest.spyOn(console, "error").mockImplementation(() => {});

    await svc.generateAndSave(appt._id.toString());

    const doc = await DischargeSummary.findOne({ appointment_id: appt._id });
    expect(doc).not.toBeNull();
    expect(doc.summary).toContain("Patient presented with:");
  });

  test("does not throw even if the entire operation fails unexpectedly", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    // Pass a string that isn't even a valid ObjectId-like value
    await expect(svc.generateAndSave("not-an-id")).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("dischargeSummaryService.getPatientHistory", () => {
  test("returns empty array when no summaries exist", async () => {
    const id = new mongoose.Types.ObjectId();
    const result = await svc.getPatientHistory(id, 5);
    expect(result).toEqual([]);
  });

  test("returns summaries in oldest-first order", async () => {
    const { patient } = await buildScenario();
    const docId  = new mongoose.Types.ObjectId();
    const appt1Id = new mongoose.Types.ObjectId();
    const appt2Id = new mongoose.Types.ObjectId();

    const base = { patient_id: patient._id, doctor_id: docId, is_deleted: false };
    await DischargeSummary.create({ ...base, appointment_id: appt1Id, summary: "First visit.", generated_at: new Date("2026-01-01") });
    await DischargeSummary.create({ ...base, appointment_id: appt2Id, summary: "Second visit.", generated_at: new Date("2026-02-01") });

    const result = await svc.getPatientHistory(patient._id, 5);
    expect(result).toHaveLength(2);
    expect(result[0].summary).toBe("First visit.");
    expect(result[1].summary).toBe("Second visit.");
  });

  test("respects the limit parameter", async () => {
    const { patient } = await buildScenario();
    const docId = new mongoose.Types.ObjectId();
    for (let i = 0; i < 7; i++) {
      const fakeApptId = new mongoose.Types.ObjectId();
      await DischargeSummary.create({ appointment_id: fakeApptId, patient_id: patient._id, doctor_id: docId, summary: `Visit ${i}` });
    }
    const result = await svc.getPatientHistory(patient._id, 5);
    expect(result).toHaveLength(5);
  });

  test("excludes soft-deleted documents", async () => {
    const { patient } = await buildScenario();
    const docId      = new mongoose.Types.ObjectId();
    const fakeApptId = new mongoose.Types.ObjectId();
    await DischargeSummary.create({ appointment_id: fakeApptId, patient_id: patient._id, doctor_id: docId, summary: "Deleted.", is_deleted: true });
    const result = await svc.getPatientHistory(patient._id, 5);
    expect(result).toHaveLength(0);
  });
});

describe("dischargeSummaryService.getForAppointment", () => {
  test("returns null when no summary exists for appointment", async () => {
    const result = await svc.getForAppointment(new mongoose.Types.ObjectId());
    expect(result).toBeNull();
  });

  test("returns the summary document when it exists", async () => {
    const { appt, patient } = await buildScenario();
    const docId = new mongoose.Types.ObjectId();
    await DischargeSummary.create({
      appointment_id: appt._id, patient_id: patient._id,
      doctor_id: docId, summary: "Recovered well.",
    });
    const result = await svc.getForAppointment(appt._id);
    expect(result).not.toBeNull();
    expect(result.summary).toBe("Recovered well.");
  });

  test("returns null for soft-deleted document", async () => {
    const { appt, patient } = await buildScenario();
    const docId = new mongoose.Types.ObjectId();
    await DischargeSummary.create({
      appointment_id: appt._id, patient_id: patient._id,
      doctor_id: docId, summary: "Deleted.", is_deleted: true,
    });
    const result = await svc.getForAppointment(appt._id);
    expect(result).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Part 2 — GET /api/appointments/:id/discharge-summary access control
// ═══════════════════════════════════════════════════════════════════════════════

describe("GET /api/appointments/:id/discharge-summary", () => {
  test("patient accessing own completed appointment → 200 with null when no summary yet", async () => {
    const { appt, patToken } = await buildScenario({ status: "completed" });
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`)
      .set("Authorization", `Bearer ${patToken}`);
    expect(res.status).toBe(200);
    expect(res.body.discharge_summary).toBeNull();
  });

  test("patient accessing own appointment → 200 with summary when it exists", async () => {
    const { appt, patient, patToken, doctorProfile } = await buildScenario({ status: "completed" });
    await DischargeSummary.create({
      appointment_id: appt._id, patient_id: patient._id,
      doctor_id: doctorProfile._id, summary: "Patient discharged well.",
    });
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`)
      .set("Authorization", `Bearer ${patToken}`);
    expect(res.status).toBe(200);
    expect(res.body.discharge_summary.summary).toBe("Patient discharged well.");
  });

  test("patient accessing another patient's appointment → 403", async () => {
    const { appt } = await buildScenario({ status: "completed" });
    // Create a second patient
    const uid2 = new mongoose.Types.ObjectId();
    await User.create({ _id: uid2, name: "P2", email: "p2@test.com", role: "patient", provider_uid: uid2.toString() });
    const token2 = makeToken(uid2);
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`)
      .set("Authorization", `Bearer ${token2}`);
    expect(res.status).toBe(403);
  });

  test("doctor accessing their own case → 200", async () => {
    const { appt, patient, doctorProfile, docToken } = await buildScenario({ status: "completed" });
    await DischargeSummary.create({
      appointment_id: appt._id, patient_id: patient._id,
      doctor_id: doctorProfile._id, summary: "Follow up in 2 weeks.",
    });
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(res.status).toBe(200);
    expect(res.body.discharge_summary.summary).toBe("Follow up in 2 weeks.");
  });

  test("doctor accessing another doctor's case → 403", async () => {
    const { appt } = await buildScenario({ status: "completed" });
    const uid2 = new mongoose.Types.ObjectId();
    const otherDocUser = await User.create({
      _id: uid2, name: "Dr Other", email: "drother@test.com",
      role: "doctor", provider_uid: uid2.toString(),
    });
    await DoctorProfile.create({
      user_id: uid2, pmdc_number: "PMDC-OTH-999",
      name_as_per_cnic: "Dr Other", father_name_as_per_cnic: "X",
      specialty: "Cardiology", gender: "male",
      location: { city: "Karachi" }, contact: { phone: "0300-8888888", email: "drother@test.com" },
      consultation_fee: 2000, status: "verified",
    });
    const otherToken = makeToken(otherDocUser._id);
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(res.status).toBe(403);
  });

  test("appointment not found → 404", async () => {
    const { patToken } = await buildScenario();
    const fakeId = new mongoose.Types.ObjectId();
    const res = await request(app)
      .get(`/api/appointments/${fakeId}/discharge-summary`)
      .set("Authorization", `Bearer ${patToken}`);
    expect(res.status).toBe(404);
  });

  test("unauthenticated request → 401", async () => {
    const { appt } = await buildScenario({ status: "completed" });
    const res = await request(app)
      .get(`/api/appointments/${appt._id}/discharge-summary`);
    expect(res.status).toBe(401);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Part 3 — POST /api/appointments/:id/complete triggers async generation
// ═══════════════════════════════════════════════════════════════════════════════

describe("POST /api/appointments/:id/complete", () => {
  test("completes appointment and returns immediately (200) even if AI is slow", async () => {
    const { appt, docToken } = await buildScenario({ status: "confirmed" });
    // generateAndSave is fire-and-forget — endpoint must return before AI completes
    const res = await request(app)
      .post(`/api/appointments/${appt._id}/complete`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(res.status).toBe(200);
    expect(res.body.appointment.status).toBe("completed");
  });

  test("cannot complete a non-confirmed appointment → 409", async () => {
    const { appt, docToken } = await buildScenario({ status: "completed" });
    const res = await request(app)
      .post(`/api/appointments/${appt._id}/complete`)
      .set("Authorization", `Bearer ${docToken}`);
    expect(res.status).toBe(409);
  });
});
