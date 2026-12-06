// =============================================================================
// Backend/tests/reportPrivacy.test.js — who may see AI reports and interview
// sessions (transcripts). Rule: services/reportAccessService.js
//
// A doctor sees only the reports/sessions from their own confirmed or completed
// consultations, even when they are assigned to the patient. The patient sees
// all of their own; admins see everything.
// =============================================================================
process.env.JWT_SECRET = "test_secret_for_jest";

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Report                  = require("../models/Report");
const Appointment             = require("../models/Appointment");
const Session                 = require("../models/Session");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); });

const auth = (user) => `Bearer ${jwt.sign({ sub: String(user._id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const get  = (path, user) => request(app).get(path).set("Authorization", auth(user));

let seq = 0;
async function doctor(patient) {
  seq += 1;
  const user = await User.create({ name: `Dr ${seq}`, email: `rp-d${seq}@t.com`, role: "doctor" });
  const profile = await DoctorProfile.create({
    user_id: user._id, pmdc_number: `RP-${seq}`, name_as_per_cnic: "D", father_name_as_per_cnic: "F", specialty: "Cardiologist",
    gender: "female", location: { city: "Lahore" }, contact: { phone: "0", email: `rp-d${seq}@t.com` }, status: "verified",
  });
  // Both doctors are assigned to the patient — assignment alone must not reveal other consultations
  await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: profile._id, status: "active" });
  return { user, profile };
}

// One interview (session + report), optionally booked with a doctor
async function consultation(patient, profile, status = "confirmed") {
  seq += 1;
  const session = await Session.create({ patient_id: patient._id, status: "completed" });
  const report = await Report.create({ session_id: session._id, patient_id: patient._id });
  if (profile) {
    await Appointment.create({
      patient_id: patient._id, doctor_id: profile._id, assignment_id: new mongoose.Types.ObjectId(),
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status, report_id: report._id,
    });
  }
  return { session, report };
}

async function world() {
  seq += 1;
  const patient = await Patient.create({ name: "Sara", contact: { email: `rp-p${seq}@t.com` } });
  const patientUser = await User.create({ name: "Sara", email: `rp-p${seq}@t.com`, role: "patient", patient_id: patient._id });
  const admin = await User.create({ name: "Admin", email: `rp-a${seq}@t.com`, role: "admin" });
  const drA = await doctor(patient);
  const drB = await doctor(patient);
  const mine    = await consultation(patient, drA.profile);              // Dr A's approved case
  const theirs  = await consultation(patient, drB.profile, "completed"); // Dr B's case
  const pending = await consultation(patient, drA.profile, "pending_admin_review");
  const unbooked = await consultation(patient, null);                    // never booked
  return { patient, patientUser, admin, drA, drB, mine, theirs, pending, unbooked };
}

const ids = (list) => list.map((r) => String(r._id)).sort();

describe("reports", () => {
  test("a doctor's report lists only contain their own approved consultations", async () => {
    const w = await world();
    const viaReports  = await get(`/api/reports/patient/${w.patient._id}`, w.drA.user);
    const viaPatients = await get(`/api/patients/${w.patient._id}/reports`, w.drA.user);
    expect(viaReports.status).toBe(200);
    expect(viaReports.body.total).toBe(1);
    expect(ids(viaReports.body.results)).toEqual([String(w.mine.report._id)]);
    expect(ids(viaPatients.body)).toEqual([String(w.mine.report._id)]);
  });

  test("a doctor opens their own report, but not another doctor's, a pending or an unbooked one", async () => {
    const w = await world();
    expect((await get(`/api/reports/${w.mine.report._id}`, w.drA.user)).status).toBe(200);
    expect((await get(`/api/reports/session/${w.mine.session._id}`, w.drA.user)).status).toBe(200);
    for (const other of [w.theirs, w.pending, w.unbooked]) {
      expect((await get(`/api/reports/${other.report._id}`, w.drA.user)).status).toBe(403);
      expect((await get(`/api/reports/session/${other.session._id}`, w.drA.user)).status).toBe(403);
    }
    // …and the other doctor sees their own
    expect((await get(`/api/reports/${w.theirs.report._id}`, w.drB.user)).status).toBe(200);
  });

  test("the patient and admins still see every report", async () => {
    const w = await world();
    for (const user of [w.patientUser, w.admin]) {
      const res = await get(`/api/reports/patient/${w.patient._id}`, user);
      expect(res.body.total).toBe(4);
    }
    expect((await get(`/api/reports/${w.theirs.report._id}`, w.patientUser)).status).toBe(200);
  });
});

describe("interview sessions (transcripts)", () => {
  test("a doctor sees only the sessions behind their own consultations", async () => {
    const w = await world();
    expect((await get(`/api/sessions/${w.mine.session._id}`, w.drA.user)).status).toBe(200);
    for (const other of [w.theirs, w.pending, w.unbooked]) {
      expect((await get(`/api/sessions/${other.session._id}`, w.drA.user)).status).toBe(403);
    }
    const list = await get(`/api/sessions/patient/${w.patient._id}`, w.drA.user);
    expect(ids(list.body)).toEqual([String(w.mine.session._id)]);
    const latest = await get(`/api/sessions/patient/${w.patient._id}/latest`, w.drA.user);
    expect(String(latest.body._id)).toBe(String(w.mine.session._id));
  });

  test("the patient and admins still see every session", async () => {
    const w = await world();
    for (const user of [w.patientUser, w.admin]) {
      const list = await get(`/api/sessions/patient/${w.patient._id}`, user);
      expect(list.body).toHaveLength(4);
    }
  });
});
