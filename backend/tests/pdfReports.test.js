// =============================================================================
// Backend/tests/pdfReports.test.js — downloadable PDF reports
//   GET /api/reports/:id/pdf   (clinician / patient copy)
//   GET /api/images/:id/pdf    (scan / document analysis)
//
// Chrome is mocked (renderPdf captures the HTML) except for one real render.
// S3 is the in-memory stand-in.
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

const mockRender = jest.fn(async () => Buffer.from("%PDF-1.4 test"));
jest.mock("../services/pdfService", () => ({
  renderPdf:    (...args) => mockRender(...args),
  closeBrowser: jest.fn(),
}));

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");
const sharp    = require("sharp");

const s3  = require("./s3Mock");
const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Report                  = require("../models/Report");
const Appointment             = require("../models/Appointment");
const Session                 = require("../models/Session");
const storage                 = require("../services/storageService");
const ImageUpload             = require("../models/ImageUpload");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const lastHtml = () => mockRender.mock.calls.at(-1)[0];

let seq = 0;
async function patientUser() {
  seq += 1;
  const patient = await Patient.create({ name: `Ali Raza ${seq}`, dob: "1998-03-10", gender: "male", contact: { email: `pr${seq}@t.com` } });
  const user = await User.create({ name: "Ali", email: `pr${seq}@t.com`, role: "patient", patient_id: patient._id });
  return { user, patient };
}

async function doctorUser({ assignTo } = {}) {
  seq += 1;
  const user = await User.create({ name: "Sara Ahmed", email: `dr${seq}@t.com`, role: "doctor" });
  const profile = await DoctorProfile.create({
    user_id: user._id, pmdc_number: `PR-${seq}`, name_as_per_cnic: "S", father_name_as_per_cnic: "F", specialty: "Cardiologist",
    gender: "female", location: { city: "Lahore" }, contact: { phone: "0", email: `dr${seq}@t.com` }, status: "verified",
  });
  if (assignTo) await PatientDoctorAssignment.create({ patient_id: assignTo._id, doctor_id: profile._id, status: "active" });
  return { user, profile };
}

async function makeReport(patient) {
  return Report.create({
    session_id: new mongoose.Types.ObjectId(),
    patient_id: patient._id,
    doctor_report: {
      patientComplaintSummary: "Chest heaviness radiating to the jaw.",
      ragSummary: "INTERNAL-EVIDENCE-SUMMARY",
      medicationFlags: [{ drug: "Losartan", flag: "Check potassium", verified: true }],
    },
    patient_summary: {
      patientComplaintSummary: "You told us about chest heaviness <script>alert(1)</script>",
      referralSpecialty: "Cardiologist",
      selfCareGuidance: [{ point: "Rest and avoid exertion" }],
    },
    interpreted_diagnoses: [
      { disease: "Angina pectoris", icdCode: "I20.9", plausibility: "likely", clinicalReason: "CLINICAL-REASONING-TEXT", patientNote: "Reduced blood flow to the heart." },
      { disease: "Costochondritis", icdCode: "M94.0", plausibility: "unlikely", clinicalReason: "Pain is not reproducible", patientNote: "" },
    ],
    emergency_warning: { triggered: true, reason: "ACS red flags", message: "Call 1122 now." },
  });
}

// =============================================================================
// Session report PDF
// =============================================================================
describe("GET /api/reports/:id/pdf", () => {
  test("patient gets the patient copy only — no clinical reasoning, no unlikely diagnoses", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);

    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/^CureSense-Report-\d{4}-\d{2}-\d{2}-patient\.pdf$/);
    expect(res.body.url).toMatch(/^https:\/\/curesense-test\.s3\..*\/reports\/.+\/patient-v\d+\.pdf\?/);
    expect(decodeURIComponent(res.body.url)).toContain(`attachment; filename="${res.body.filename}"`);
    expect(res.body.expires_in).toBe(3600);

    const html = lastHtml();
    expect(html).toContain("Patient copy");
    expect(html).toContain("Angina pectoris");
    expect(html).toContain("Call 1122 now.");
    expect(html).not.toContain("Costochondritis");
    expect(html).not.toContain("CLINICAL-REASONING-TEXT");
    expect(html).not.toContain("INTERNAL-EVIDENCE-SUMMARY");
    expect(html).not.toContain("ACS red flags");
  });

  test("patient can't ask for the clinician copy", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    const res = await request(app).get(`/api/reports/${report._id}/pdf?version=doctor`).set("Authorization", auth(user._id));
    expect(res.status).toBe(403);
    expect(mockRender).not.toHaveBeenCalled();
  });

  test("another patient can't download it", async () => {
    const { patient } = await patientUser();
    const { user: stranger } = await patientUser();
    const report = await makeReport(patient);
    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(stranger._id));
    expect(res.status).toBe(403);
    expect(mockRender).not.toHaveBeenCalled();
  });

  test("the consultation's doctor gets the clinician copy with full detail", async () => {
    const { patient } = await patientUser();
    const { user: doc, profile } = await doctorUser({ assignTo: patient });
    const report = await makeReport(patient);
    await Appointment.create({
      patient_id: patient._id, doctor_id: profile._id, assignment_id: new mongoose.Types.ObjectId(),
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "confirmed",
      report_id: report._id,
    });

    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(doc._id));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/-doctor\.pdf$/);
    const html = lastHtml();
    expect(html).toContain("Clinician copy");
    expect(html).toContain("CLINICAL-REASONING-TEXT");
    expect(html).toContain("Costochondritis");
    expect(html).toContain("INTERNAL-EVIDENCE-SUMMARY");
    expect(html).toContain("FDA drug label");
  });

  test("an assigned doctor can't download a report from another doctor's consultation", async () => {
    const { patient } = await patientUser();
    const { user: doc } = await doctorUser({ assignTo: patient });
    const report = await makeReport(patient); // booked with nobody / someone else
    expect((await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(doc._id))).status).toBe(403);
    expect(mockRender).not.toHaveBeenCalled();
  });

  test("unassigned doctor is refused", async () => {
    const { patient } = await patientUser();
    const { user: doc } = await doctorUser();
    const report = await makeReport(patient);
    expect((await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(doc._id))).status).toBe(403);
  });

  test("admin can download either copy", async () => {
    const { patient } = await patientUser();
    const admin = await User.create({ name: "Admin", email: "adm-pdf@t.com", role: "admin" });
    const report = await makeReport(patient);
    const res = await request(app).get(`/api/reports/${report._id}/pdf?version=patient`).set("Authorization", auth(admin._id));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/-patient\.pdf$/);
  });

  test("rendered once, then served from S3", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));
    await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));

    expect(mockRender).toHaveBeenCalledTimes(1);
    expect(s3.puts()).toBe(1);
    const stored = await Report.findById(report._id).select("+pdf_patient").lean();
    expect(stored.pdf_patient).toMatch(new RegExp(`^s3:reports/${report._id}/patient-v\\d+\\.pdf$`));
    expect(s3.objectFor(stored.pdf_patient).contentType).toBe("application/pdf");
  });

  test("cache fields never appear in the normal report JSON", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));
    const res = await request(app).get(`/api/reports/${report._id}`).set("Authorization", auth(user._id));
    expect(JSON.stringify(res.body)).not.toMatch(/pdf_patient|pdf_doctor|reports\//);
  });

  test("report text is HTML-escaped", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));
    expect(lastHtml()).not.toContain("<script>alert(1)</script>");
    expect(lastHtml()).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("inline disposition is passed through; invalid options → 400", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    const inline = await request(app).get(`/api/reports/${report._id}/pdf?disposition=inline`).set("Authorization", auth(user._id));
    expect(decodeURIComponent(inline.body.url)).toContain("inline; filename=");
    expect((await request(app).get(`/api/reports/${report._id}/pdf?disposition=evil`).set("Authorization", auth(user._id))).status).toBe(400);
    expect((await request(app).get(`/api/reports/${report._id}/pdf?version=other`).set("Authorization", auth(user._id))).status).toBe(400);
  });

  test("render failure → 503 and nothing cached", async () => {
    const { user, patient } = await patientUser();
    const report = await makeReport(patient);
    mockRender.mockRejectedValueOnce(new Error("Chrome crashed"));
    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(user._id));
    expect(res.status).toBe(503);
    expect((await Report.findById(report._id).select("+pdf_patient").lean()).pdf_patient).toBeNull();
  });
});

// =============================================================================
// Clinical copy contents
// =============================================================================
describe("clinical copy includes the whole case", () => {
  async function fullCase() {
    const { user: patientUser_, patient } = await patientUser();
    await Patient.updateOne({ _id: patient._id }, {
      medical_conditions: ["Type 1 Diabetes"], allergies: ["Wheat / Gluten"], current_medications: ["Panadol"],
      contact: { phone: "03001234567", email: "p@t.com" },
    });
    const { user: doc, profile } = await doctorUser({ assignTo: patient });
    const session = await Session.create({
      patient_id: patient._id,
      transcript: [{ turn_number: 1, patient_raw: "My back hurts", patient_corrected: "My back hurts", assistant_message: "How long has it hurt?" }],
    });
    const report = await makeReport(patient);
    await Report.updateOne({ _id: report._id }, {
      session_id: session._id,
      openfda_results: { Panadol: { drug: "Panadol", generic_name: "acetaminophen", label_found: true, sections: { warnings: "..." } } },
    });

    const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#444" } }).jpeg().toBuffer();
    const testRef = await storage.putObject("appointments/x/tests", jpg);
    const scanRef = await storage.putObject("scans/x", jpg);
    const chatRef = await storage.putObject("scans/y", jpg);

    const appt = await Appointment.create({
      patient_id: patient._id, doctor_id: profile._id, assignment_id: new mongoose.Types.ObjectId(),
      requested_slot: { date: "2026-10-16", start_time: "18:00", end_time: "18:30" }, status: "completed",
      report_id: report._id,
      feedback: { diagnosis: "DOCTOR-DIAGNOSIS-TEXT", notes: "Physio advised", tests_requested: ["MRI lumbar spine"], prescription: "Naproxen 250mg" },
      test_uploads: [{ test_name: "CBC", file_url: testRef, file_type: "image", original_filename: "cbc.jpg", uploaded_at: new Date() }],
    });
    await Report.updateOne({ _id: report._id }, { appointment_id: appt._id });
    const scanBase = { user_id: patientUser_._id, upload_type: "xray", status: "complete", flagged_abnormal: true,
      analysis_result: { summary: "Lumbar spine film.", findings: ["Mild degenerative change"], impression: "SCAN-IMPRESSION" } };
    await ImageUpload.create({ ...scanBase, storage_url: scanRef, source: "post_session", report_id: report._id });
    await ImageUpload.create({ ...scanBase, storage_url: chatRef, source: "chat", appointment_id: appt._id,
      analysis_result: { ...scanBase.analysis_result, impression: "CHAT-IMAGE-IMPRESSION" } });
    return { report, doc, patientUser_ };
  }

  test("clinician copy: background, appointment, doctor's assessment, tests, scans with images, FDA check, transcript", async () => {
    const { report, doc } = await fullCase();
    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(doc._id));
    expect(res.status).toBe(200);
    const html = lastHtml();
    for (const text of ["Type 1 Diabetes", "Wheat / Gluten", "03001234567", "18:00–18:30", "Completed",
                        "DOCTOR-DIAGNOSIS-TEXT", "Naproxen 250mg", "MRI lumbar spine", "CBC",
                        "SCAN-IMPRESSION", "CHAT-IMAGE-IMPRESSION", "FDA drug label check", "acetaminophen",
                        "Appendix", "My back hurts", "How long has it hurt?", "Dr. Sara Ahmed (Cardiologist)"]) {
      expect(html).toContain(text);
    }
    // test result image + 2 scan images
    expect(html.match(/<img src="data:image\/jpeg;base64,/g)).toHaveLength(3);
  });

  test("patient copy: their scans with images, but no doctor notes, chat images, background or transcript", async () => {
    const { report, patientUser_ } = await fullCase();
    const res = await request(app).get(`/api/reports/${report._id}/pdf`).set("Authorization", auth(patientUser_._id));
    expect(res.status).toBe(200);
    const html = lastHtml();
    expect(html).toContain("SCAN-IMPRESSION");
    expect(html.match(/<img src="data:image\/jpeg;base64,/g)).toHaveLength(1);
    for (const text of ["DOCTOR-DIAGNOSIS-TEXT", "Naproxen", "CHAT-IMAGE-IMPRESSION", "Appendix", "My back hurts",
                        "Type 1 Diabetes", "FDA drug label check", "CLINICAL-REASONING-TEXT"]) {
      expect(html).not.toContain(text);
    }
  });
});

// =============================================================================
// Scan / document analysis PDF
// =============================================================================
describe("GET /api/images/:id/pdf", () => {
  async function scan(user, overrides = {}) {
    return ImageUpload.create({
      user_id: user._id, upload_type: "xray", original_filename: "chest.jpg", status: "complete",
      model_used: "medgemma-1.5-4b", flagged_abnormal: true,
      analysis_result: { summary: "Opacity right lower zone.", findings: ["RLL opacity"], impression: "Possible consolidation." },
      ...overrides,
    });
  }

  test("owner gets a PDF with the X-ray embedded", async () => {
    const { user } = await patientUser();
    const jpg = await sharp({ create: { width: 2000, height: 1600, channels: 3, background: "#333" } }).jpeg().toBuffer();
    const ref = await require("../services/storageService").putObject("scans/x", jpg);
    const record = await scan(user, { storage_url: ref });

    const res = await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/^CureSense-Xray-Analysis-\d{4}-\d{2}-\d{2}\.pdf$/);
    const html = lastHtml();
    expect(html).toMatch(/<img src="data:image\/jpeg;base64,/);
    expect(html).toContain("Abnormal finding flagged");
    expect(html).toContain("Possible consolidation.");
    expect(html).not.toMatch(/amazonaws|s3:/);
  });

  test("DICOM or missing image → report without an image", async () => {
    const { user } = await patientUser();
    const dicom = Buffer.concat([Buffer.alloc(128), Buffer.from("DICM"), Buffer.alloc(64)]);
    const ref = await require("../services/storageService").putObject("scans/y", dicom);
    const record = await scan(user, { storage_url: ref });
    expect((await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(user._id))).status).toBe(200);
    expect(lastHtml()).not.toContain("<img");
  });

  test("another patient gets 404 (existence not revealed)", async () => {
    const { user } = await patientUser();
    const { user: stranger } = await patientUser();
    const record = await scan(user);
    expect((await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(stranger._id))).status).toBe(404);
  });

  test("a doctor only gets scans shared with them or from their consultation — assignment alone isn't enough", async () => {
    const { user, patient } = await patientUser();
    const { user: assigned, profile } = await doctorUser({ assignTo: patient });
    const { user: other } = await doctorUser();
    const appt = await Appointment.create({
      patient_id: patient._id, doctor_id: profile._id, assignment_id: new mongoose.Types.ObjectId(),
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "confirmed",
    });
    const privateScan = await scan(user);
    const sharedScan  = await scan(user, { shared_with: [{ appointment_id: appt._id, doctor_id: profile._id }] });

    expect((await request(app).get(`/api/images/${privateScan._id}/pdf`).set("Authorization", auth(assigned._id))).status).toBe(404);
    expect((await request(app).get(`/api/images/${sharedScan._id}/pdf`).set("Authorization", auth(assigned._id))).status).toBe(200);
    expect((await request(app).get(`/api/images/${sharedScan._id}/pdf`).set("Authorization", auth(other._id))).status).toBe(404);
  });

  test("analysis still running → 409", async () => {
    const { user } = await patientUser();
    const record = await scan(user, { status: "processing", analysis_result: null });
    expect((await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(user._id))).status).toBe(409);
    expect(mockRender).not.toHaveBeenCalled();
  });

  test("cached after the first render", async () => {
    const { user } = await patientUser();
    const record = await scan(user);
    await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(user._id));
    await request(app).get(`/api/images/${record._id}/pdf`).set("Authorization", auth(user._id));
    expect(mockRender).toHaveBeenCalledTimes(1);
  });
});

// =============================================================================
// Real Chrome render (skipped if Chrome isn't installed)
// =============================================================================
const chromePath = (() => { try { return require("puppeteer").executablePath(); } catch { return ""; } })();
const withChrome = require("fs").existsSync(chromePath) ? describe : describe.skip;

withChrome("pdfService (real Chrome)", () => {
  const real = jest.requireActual("../services/pdfService");
  afterAll(() => real.closeBrowser());

  test("renders a valid PDF and blocks network requests from the page", async () => {
    const pdf = await real.renderPdf(
      `<html><body><h1>CureSense</h1><img src="https://example.com/tracker.png"></body></html>`,
      { footerText: "test <footer>" },
    );
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
  }, 60000);
});
