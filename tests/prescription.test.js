// =============================================================================
// Backend/tests/prescription.test.js — doctor prescriptions
//   POST /api/appointments/:id/prescription   (issue / new version)
//   GET  /api/appointments/:id/prescription   (active + versions)
//   GET  /api/prescriptions/:id/pdf           (signed PDF link)
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

const mockRender = jest.fn(async () => Buffer.from("%PDF-1.4 test"));
jest.mock("../services/pdfService", () => ({
  renderPdf:    (...args) => mockRender(...args),
  closeBrowser: jest.fn(),
}));

const mockPush = jest.fn().mockResolvedValue(undefined);
jest.mock("../services/notificationService", () => ({
  sendPushNotification: (...args) => mockPush(...args),
  notifyUser:           jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../services/emailService", () => ({
  sendNotificationEmail:       jest.fn().mockResolvedValue(undefined),
  sendVerificationLinkEmail:   jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLinkEmail:  jest.fn().mockResolvedValue(undefined),
  sendPasswordChangedEmail:    jest.fn().mockResolvedValue(true),
  sendDoctorRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendDoctorApprovalEmail:     jest.fn().mockResolvedValue(undefined),
  sendDoctorRejectionEmail:    jest.fn().mockResolvedValue(undefined),
}));

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const s3  = require("./s3Mock");
const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User          = require("../models/User");
const Patient       = require("../models/Patient");
const DoctorProfile = require("../models/DoctorProfile");
const Appointment   = require("../models/Appointment");
const Prescription  = require("../models/Prescription");
const Report        = require("../models/Report");
const emailService  = require("../services/emailService");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const flush = () => new Promise((r) => setTimeout(r, 30));

let seq = 0;
async function scenario({ status = "completed" } = {}) {
  seq += 1;
  const patient = await Patient.create({ name: "Hassan Raheem", dob: "2005-03-10", gender: "male", contact: { email: `rx${seq}@t.com` } });
  const patientUser = await User.create({ name: "Hassan", email: `rx${seq}@t.com`, role: "patient", patient_id: patient._id, expo_push_token: "ExponentPushToken[abc]" });
  const doctorUser = await User.create({ name: "Hassan Raheem", email: `rxd${seq}@t.com`, role: "doctor" });
  const doctor = await DoctorProfile.create({
    user_id: doctorUser._id, pmdc_number: `PMDC-${seq}`, name_as_per_cnic: "H", father_name_as_per_cnic: "F",
    specialty: "Neurologist", sub_specialty: "Spine", gender: "male", status: "verified", hospital_clinic: "QIH",
    location: { city: "Islamabad", address: "G-15/1" }, contact: { phone: "03105749382", email: `rxd${seq}@t.com` },
    education: [{ degree: "MBBS", institution: "RMU", year: 2015 }, { degree: "FCPS", institution: "CPSP", year: 2021 }],
  });
  const appt = await Appointment.create({
    patient_id: patient._id, doctor_id: doctor._id, assignment_id: new mongoose.Types.ObjectId(),
    requested_slot: { date: "2026-10-21", start_time: "09:00", end_time: "09:30" }, status,
  });
  return { patient, patientUser, doctorUser, doctor, appt };
}

const RX = {
  diagnosis: "Lumbar muscle strain",
  items: [
    { medicine: "Naproxen", strength: "250 mg", form: "Tablet", dose: "1+0+1", timing: "after_meal", duration: "5 days", instructions: "Stop if stomach pain" },
    { medicine: "Omeprazole", strength: "20 mg", form: "Capsule", dose: "1+0+0", timing: "empty_stomach", duration: "5 days" },
  ],
  advice: "Stay gently active.",
  tests: ["X-ray lumbar spine"],
};

const issue = (s, body = RX, as = s.doctorUser) =>
  request(app).post(`/api/appointments/${s.appt._id}/prescription`).set("Authorization", auth(as._id)).send(body);

// =============================================================================
describe("issuing a prescription", () => {
  test("the appointment's doctor issues v1 with a frozen letterhead snapshot", async () => {
    const s = await scenario();
    const res = await issue(s);
    expect(res.status).toBe(201);
    const rx = res.body.prescription;
    expect(rx.version).toBe(1);
    expect(rx.status).toBe("active");
    expect(rx.rx_number).toMatch(/^RX-\d{6}-[0-9A-F]{6}$/);
    expect(rx.items).toHaveLength(2);
    expect(rx.snapshot.doctor).toMatchObject({
      name: "Dr. Hassan Raheem", degrees: "MBBS, FCPS", specialty: "Neurologist · Spine",
      pmdc_number: s.doctor.pmdc_number, clinic: "QIH", address: "G-15/1, Islamabad", phone: "03105749382",
    });
    expect(rx.snapshot.patient).toMatchObject({ name: "Hassan Raheem", gender: "male" });
    expect(rx.snapshot.patient.age).toBeGreaterThan(18);
  });

  test("the patient is notified by push and email", async () => {
    const s = await scenario();
    await issue(s);
    await flush();
    expect(mockPush).toHaveBeenCalledWith("ExponentPushToken[abc]", expect.objectContaining({ title: "New prescription" }));
    expect(emailService.sendNotificationEmail).toHaveBeenCalledWith(`rx${seq}@t.com`, expect.objectContaining({ subject: "You have a new prescription" }));
  });

  test.each([
    ["no medicines",          { ...RX, items: [] }],
    ["medicine name missing", { ...RX, items: [{ dose: "1+0+1" }] }],
    ["non-text field",        { ...RX, items: [{ medicine: { $ne: 1 } }] }],
    ["bad timing",            { ...RX, items: [{ medicine: "X", timing: "whenever" }] }],
    ["too many medicines",    { ...RX, items: Array.from({ length: 21 }, (_, i) => ({ medicine: `M${i}` })) }],
    ["over-long field",       { ...RX, diagnosis: "x".repeat(301) }],
    ["past follow-up",        { ...RX, follow_up_date: "2020-01-01" }],
    ["invalid follow-up",     { ...RX, follow_up_date: "not-a-date" }],
  ])("%s → 400", async (_label, body) => {
    const s = await scenario();
    const res = await issue(s, body);
    expect(res.status).toBe(400);
    expect(await Prescription.countDocuments({})).toBe(0);
  });

  test("another doctor can't write it; patients can't either", async () => {
    const s = await scenario();
    const other = await scenario();
    expect((await issue(s, RX, other.doctorUser)).status).toBe(403);
    expect((await issue(s, RX, s.patientUser)).status).toBe(403);
  });

  test("only for confirmed or completed appointments", async () => {
    const s = await scenario({ status: "pending_admin_review" });
    expect((await issue(s)).status).toBe(409);
  });

  test("editing issues v2, supersedes v1, keeps the same Rx number", async () => {
    const s = await scenario();
    const v1 = (await issue(s)).body.prescription;
    const v2 = (await issue(s, { ...RX, items: [{ medicine: "Paracetamol", dose: "1+1+1" }] })).body.prescription;

    expect(v2.version).toBe(2);
    expect(v2.rx_number).toBe(v1.rx_number);
    expect((await Prescription.findById(v1._id)).status).toBe("superseded");
    expect(await Prescription.countDocuments({ appointment_id: s.appt._id, status: "active" })).toBe(1);
    await flush();
    expect(mockPush).toHaveBeenLastCalledWith("ExponentPushToken[abc]", expect.objectContaining({ title: "Prescription updated" }));
  });
});

// =============================================================================
describe("reading a prescription", () => {
  test("patient sees the active version and the version list", async () => {
    const s = await scenario();
    await issue(s);
    await issue(s, { ...RX, advice: "Updated advice" });
    const res = await request(app).get(`/api/appointments/${s.appt._id}/prescription`).set("Authorization", auth(s.patientUser._id));
    expect(res.status).toBe(200);
    expect(res.body.prescription.version).toBe(2);
    expect(res.body.prescription.advice).toBe("Updated advice");
    expect(res.body.versions.map((v) => [v.version, v.status])).toEqual([[2, "active"], [1, "superseded"]]);
    expect(JSON.stringify(res.body)).not.toMatch(/pdf_file/);
  });

  test("no prescription yet → null", async () => {
    const s = await scenario();
    const res = await request(app).get(`/api/appointments/${s.appt._id}/prescription`).set("Authorization", auth(s.patientUser._id));
    expect(res.body).toEqual({ prescription: null, versions: [] });
  });

  test("another patient gets 404; admin can read", async () => {
    const s = await scenario();
    const other = await scenario();
    await issue(s);
    expect((await request(app).get(`/api/appointments/${s.appt._id}/prescription`).set("Authorization", auth(other.patientUser._id))).status).toBe(404);
    const admin = await User.create({ name: "A", email: "adm-rx@t.com", role: "admin" });
    expect((await request(app).get(`/api/appointments/${s.appt._id}/prescription`).set("Authorization", auth(admin._id))).status).toBe(200);
  });
});

// =============================================================================
describe("prescription PDF", () => {
  test("patient downloads a properly named PDF with the doctor's letterhead and medicines", async () => {
    const s = await scenario();
    const rx = (await issue(s)).body.prescription;
    const res = await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/^Prescription_Hassan-Raheem_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(decodeURIComponent(res.body.url)).toContain(`attachment; filename="${res.body.filename}"`);

    const html = mockRender.mock.calls.at(-1)[0];
    for (const text of ["Dr. Hassan Raheem", "MBBS, FCPS", "PMDC Reg. No.", s.doctor.pmdc_number, "QIH", "Naproxen 250 mg",
                        "1+0+1", "After meals", "Lumbar muscle strain", "X-ray lumbar spine", "Digitally issued via CureSense"]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain("SUPERSEDED");
  });

  test("lowercase names are capitalised and the city isn't repeated in the address", async () => {
    const s = await scenario();
    await Patient.updateOne({ _id: s.patient._id }, { name: "moiza imran" });
    await DoctorProfile.updateOne({ _id: s.doctor._id }, { location: { city: "Islamabad", address: "Blue Area, Islamabad" } });
    const rx = (await issue(s)).body.prescription;
    expect(rx.snapshot.patient.name).toBe("Moiza Imran");
    expect(rx.snapshot.doctor.address).toBe("Blue Area, Islamabad");
    const res = await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    expect(res.body.filename).toMatch(/^Prescription_Moiza-Imran_/);
  });

  test("letterhead stays as issued even if the doctor's profile changes later", async () => {
    const s = await scenario();
    const rx = (await issue(s)).body.prescription;
    await DoctorProfile.updateOne({ _id: s.doctor._id }, { pmdc_number: "CHANGED-999", hospital_clinic: "New Clinic" });
    await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    const html = mockRender.mock.calls.at(-1)[0];
    expect(html).toContain(s.doctor.pmdc_number);
    expect(html).not.toContain("CHANGED-999");
  });

  test("an old version is watermarked SUPERSEDED; a later version's file name carries its version", async () => {
    const s = await scenario();
    const v1 = (await issue(s)).body.prescription;
    const v2 = (await issue(s)).body.prescription;

    await request(app).get(`/api/prescriptions/${v1._id}/pdf`).set("Authorization", auth(s.doctorUser._id));
    expect(mockRender.mock.calls.at(-1)[0]).toContain("SUPERSEDED");

    const res = await request(app).get(`/api/prescriptions/${v2._id}/pdf`).set("Authorization", auth(s.doctorUser._id));
    expect(res.body.filename).toMatch(/_v2\.pdf$/);
  });

  test("rendered once, then served from S3", async () => {
    const s = await scenario();
    const rx = (await issue(s)).body.prescription;
    await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    expect(mockRender).toHaveBeenCalledTimes(1);
  });

  test("text is HTML-escaped", async () => {
    const s = await scenario();
    const rx = (await issue(s, { ...RX, advice: "<img src=x onerror=alert(1)>" })).body.prescription;
    await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(s.patientUser._id));
    const html = mockRender.mock.calls.at(-1)[0];
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  test("another patient or doctor gets 404", async () => {
    const s = await scenario();
    const other = await scenario();
    const rx = (await issue(s)).body.prescription;
    expect((await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(other.patientUser._id))).status).toBe(404);
    expect((await request(app).get(`/api/prescriptions/${rx._id}/pdf`).set("Authorization", auth(other.doctorUser._id))).status).toBe(404);
    expect(mockRender).not.toHaveBeenCalled();
  });
});

// =============================================================================
describe("doctor feedback + clinical report", () => {
  test("the doctor's Recommendation is saved (was silently dropped before)", async () => {
    const s = await scenario();
    const res = await request(app).post(`/api/appointments/${s.appt._id}/feedback`).set("Authorization", auth(s.doctorUser._id))
      .send({ notes: "Physio advised", recommendation: "Review in one week", tests_requested: [] });
    expect(res.status).toBe(200);
    expect(res.body.feedback.recommendation).toBe("Review in one week");
  });

  test("clinical report PDF includes the issued prescription and the recommendation", async () => {
    const s = await scenario();
    const report = await Report.create({ session_id: new mongoose.Types.ObjectId(), patient_id: s.patient._id, appointment_id: s.appt._id });
    await Appointment.updateOne({ _id: s.appt._id }, { report_id: report._id, feedback: { notes: "n", recommendation: "RECOMMENDATION-TEXT" } });
    await issue(s);
    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(s.doctorUser._id));
    expect(res.status).toBe(200);
    const html = mockRender.mock.calls.at(-1)[0];
    expect(html).toContain("Prescription issued");
    expect(html).toContain("Naproxen 250 mg");
    expect(html).toContain("RECOMMENDATION-TEXT");
  });
});
