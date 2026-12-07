// =============================================================================
// Backend/tests/contracts.test.js — the API responses the web portal depends on
// must match the shared contracts in ../contracts/*.schema.json.
//
// The web side checks its browser-test fakes against the same schemas
// (web/src/__tests__/contracts.test.js), so the two can't silently drift apart.
// =============================================================================
process.env.JWT_SECRET = "test_secret_for_jest_at_least_32_characters_long";

const fs       = require("fs");
const path     = require("path");
const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const bcrypt   = require("bcryptjs");
const mongoose = require("mongoose");
const Ajv      = require("ajv");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Report                  = require("../models/Report");
const Appointment             = require("../models/Appointment");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => await clearDatabase());

const ajv = new Ajv({ allErrors: true, strict: false });
const CONTRACTS = path.join(__dirname, "..", "..", "contracts");
const schema = (name) => JSON.parse(fs.readFileSync(path.join(CONTRACTS, `${name}.schema.json`), "utf8"));

function expectContract(name, body) {
  const validate = ajv.getSchema(name) || ajv.compile(schema(name));
  const ok = validate(body);
  if (!ok) throw new Error(`Response doesn't match contracts/${name}.schema.json:\n` + ajv.errorsText(validate.errors, { separator: "\n" }));
}

const auth = (user) => `Bearer ${jwt.sign({ sub: String(user._id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;

async function world() {
  const password_hash = await bcrypt.hash("Secret@123", 4);
  const admin = await User.create({ name: "Admin", email: "admin@c.test", role: "admin", password_hash, email_verified: true });
  const doctorUser = await User.create({ name: "Dr Sara", email: "doc@c.test", role: "doctor", password_hash, email_verified: true });
  const doctor = await DoctorProfile.create({
    user_id: doctorUser._id, pmdc_number: "PMDC-C1", name_as_per_cnic: "Sara", father_name_as_per_cnic: "Ahmed",
    specialty: "Cardiologist", gender: "female", location: { city: "Lahore" }, contact: { phone: "0", email: "doc@c.test" }, status: "verified",
  });
  const patient = await Patient.create({ name: "Jane Patient", contact: { email: "jane@c.test" } });
  const report = await Report.create({
    session_id: new mongoose.Types.ObjectId(), patient_id: patient._id,
    emergency_warning: { triggered: true, reason: "Chest pain", message: "Call 1122." },
    interpreted_diagnoses: [{ disease: "Acute myocardial infarction", icdCode: "I21.9", plausibility: "likely", clinicalReason: "Crushing pain", patientNote: "" }],
    doctor_report: { patientComplaintSummary: "Chest pain", ragSummary: "ACS" },
  });
  const assignment = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doctor._id, status: "active" });
  const slot = { date: "2099-01-05", start_time: "09:00", end_time: "09:30" };
  const confirmed = await Appointment.create({
    patient_id: patient._id, doctor_id: doctor._id, assignment_id: assignment._id, report_id: report._id,
    requested_slot: slot, status: "confirmed",
    queries: [{ sender: "doctor", message: "How are you feeling?" }],
  });
  await Appointment.create({
    patient_id: patient._id, doctor_id: doctor._id, assignment_id: assignment._id,
    requested_slot: { ...slot, start_time: "10:00", end_time: "10:30" }, status: "pending_admin_review",
  });
  return { admin, doctorUser, report, confirmed };
}

describe("API contracts shared with the web portal", () => {
  test("sign-in session (doctor and admin)", async () => {
    await world();
    for (const email of ["doc@c.test", "admin@c.test"]) {
      const res = await request(app).post("/api/auth/login").send({ email, password: "Secret@123" });
      expect(res.status).toBe(200);
      expectContract("session", res.body);
    }
  });

  test("appointment as the doctor's case page reads it", async () => {
    const w = await world();
    const res = await request(app).get(`/api/appointments/${w.confirmed._id}`).set("Authorization", auth(w.doctorUser));
    expect(res.status).toBe(200);
    expectContract("appointment.doctor", res.body);
  });

  test("AI report as the doctor's case page reads it", async () => {
    const w = await world();
    const res = await request(app).get(`/api/reports/${w.report._id}`).set("Authorization", auth(w.doctorUser));
    expect(res.status).toBe(200);
    expectContract("report.doctor", res.body);
  });

  test("admin appointment review queue", async () => {
    const w = await world();
    const res = await request(app).get("/api/appointments/admin?status=pending_admin_review").set("Authorization", auth(w.admin));
    expect(res.status).toBe(200);
    expect(res.body.results.length).toBeGreaterThan(0);
    expectContract("admin-appointments", res.body);
  });
});
