// =============================================================================
// Backend/tests/image.test.js
//
// Coverage: imageController (uploadImage, listImages, getImageStatus,
//           listPatientImages) + magic-byte validation
//
// External services are mocked:
//  · AWS S3 — in-memory stand-in (tests/s3Mock.js); background job completes cleanly.
//  · axios — prevents real AI service calls from the background job.
//
// Note: file-size limit (55 MB for pdf/xray, 150 MB for ct_mri) is a boundary
//       on string.length and is not testable without a multi-MB in-memory string.
//       That check is treated as a trusted language primitive and not exercised here.
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

// ── Hoist mocks before any module loads ───────────────────────────────────────
jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

jest.mock("axios", () => ({
  post: jest.fn().mockResolvedValue({
    status: 200,
    data:   { summary: "Mock analysis", key_findings: [], recommendations: [] },
  }),
}));

const request   = require("supertest");
const jwt       = require("jsonwebtoken");
const mongoose  = require("mongoose");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User        = require("../models/User");
const Patient     = require("../models/Patient");
const DoctorProfile = require("../models/DoctorProfile");
const DoctorAvailability = require("../models/DoctorAvailability");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment = require("../models/Appointment");
const ImageUpload = require("../models/ImageUpload");

// ── Magic-byte test fixtures ──────────────────────────────────────────────────
// These are the smallest possible valid base64 strings that will trigger the
// correct magic-byte detector in _detectFileType.

// %PDF (0x25 0x50 0x44 0x46) + some padding
const PDF_BASE64  = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34]).toString("base64");
// JPEG (0xFF 0xD8 0xFF 0xE0) + JFIF marker
const JPEG_BASE64 = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]).toString("base64");
// ZIP (0x50 0x4B 0x03 0x04) — used for CT/MRI
const ZIP_BASE64  = Buffer.from([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]).toString("base64");

// ── Helpers ───────────────────────────────────────────────────────────────────

const makeToken = (userId) =>
  jwt.sign({ sub: String(userId), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

async function createPatientUser(suffix = "") {
  const email = `img-patient${suffix}@test.com`;
  const uid   = new mongoose.Types.ObjectId();
  const user  = await User.create({
    _id: uid, name: `Img Patient ${suffix}`, email, role: "patient", provider_uid: uid.toString(),
  });
  const patient = await Patient.create({
    name: `Img Patient ${suffix}`, dob: new Date("1990-01-01"), gender: "female",
    contact: { email },
    user_id: user._id,
  });
  await User.updateOne({ _id: user._id }, { $set: { patient_id: patient._id } });
  const userFull = await User.findById(user._id);
  return { user: userFull, patient, token: makeToken(user._id) };
}

async function createDoctorWithAssignment(patient) {
  const email = `img-doctor@test.com`;
  const uid   = new mongoose.Types.ObjectId();
  const user  = await User.create({
    _id: uid, name: "Img Doctor", email, role: "doctor", provider_uid: uid.toString(),
  });
  const profile = await DoctorProfile.create({
    user_id: user._id, pmdc_number: "PMDC-IMG-001", specialty: "Radiology",
    name_as_per_cnic: "Img Doctor", father_name_as_per_cnic: "Test Father",
    gender: "male", location: { city: "Karachi" }, contact: { phone: "0311-999", email },
    status: "verified",
  });
  await DoctorAvailability.create({ doctor_id: profile._id });
  const assignment = await PatientDoctorAssignment.create({
    patient_id: patient._id, doctor_id: profile._id, status: "active",
  });
  return { user, profile, assignment, token: makeToken(user._id) };
}

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
beforeEach(async () => await clearDatabase());

// =============================================================================
// 1. Upload validation (all return before background job runs)
// =============================================================================
describe("POST /api/images — upload validation", () => {
  let token;

  beforeEach(async () => {
    ({ token } = await createPatientUser("1"));
  });

  test("unauthenticated → 401", async () => {
    const res = await request(app)
      .post("/api/images")
      .send({ file_base64: PDF_BASE64, upload_type: "pdf" });
    expect(res.status).toBe(401);
  });

  test("missing file_base64 → 400", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ upload_type: "pdf" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/file_base64/);
  });

  test("invalid upload_type → 400", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: PDF_BASE64, upload_type: "unknown_type" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/upload_type/);
  });

  test("PDF content sent as xray type (mismatch) → 422", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: PDF_BASE64, upload_type: "xray" });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/PDF/i);
  });

  test("JPEG content sent as pdf type (mismatch) → 422", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: JPEG_BASE64, upload_type: "pdf" });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/image|scan/i);
  });
});

// =============================================================================
// 2. Upload happy path
// =============================================================================
describe("POST /api/images — happy path", () => {
  let user, patient, token;

  beforeEach(async () => {
    ({ user, patient, token } = await createPatientUser("2"));
  });

  test("PDF upload → 202 with id and processing status", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: PDF_BASE64, upload_type: "pdf", original_filename: "report.pdf" });

    expect(res.status).toBe(202);
    expect(res.body.id).toBeDefined();
    expect(res.body.status).toBe("processing");

    const record = await ImageUpload.findById(res.body.id);
    expect(record).not.toBeNull();
    expect(record.user_id.toString()).toBe(user._id.toString());
    expect(record.upload_type).toBe("pdf");
    expect(record.original_filename).toBe("report.pdf");
  });

  test("xray (JPEG) upload → 202 with record created in DB", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: JPEG_BASE64, upload_type: "xray" });

    expect(res.status).toBe(202);
    const record = await ImageUpload.findById(res.body.id);
    expect(record.upload_type).toBe("xray");
  });

  test("ct_mri (ZIP) upload → 202 with record created", async () => {
    const res = await request(app)
      .post("/api/images")
      .set("Authorization", `Bearer ${token}`)
      .send({ file_base64: ZIP_BASE64, upload_type: "ct_mri" });

    expect(res.status).toBe(202);
    const record = await ImageUpload.findById(res.body.id);
    expect(record.upload_type).toBe("ct_mri");
  });
});

// =============================================================================
// 3. List own images
// =============================================================================
describe("GET /api/images — listImages", () => {
  test("returns only the authenticated user's records", async () => {
    const { user: u1, token: t1 } = await createPatientUser("3a");
    const { user: u2 } = await createPatientUser("3b");

    await ImageUpload.create({ user_id: u1._id, upload_type: "pdf",  status: "complete" });
    await ImageUpload.create({ user_id: u1._id, upload_type: "xray", status: "processing" });
    await ImageUpload.create({ user_id: u2._id, upload_type: "pdf",  status: "complete" });

    const res = await request(app)
      .get("/api/images")
      .set("Authorization", `Bearer ${t1}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body.every(r => r.upload_type !== undefined)).toBe(true);
  });

  test("returns empty array when user has no uploads", async () => {
    const { token } = await createPatientUser("3c");
    const res = await request(app).get("/api/images").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(0);
  });

  test("response does not include storage_url (security: raw URL not exposed)", async () => {
    const { user, token } = await createPatientUser("3d");
    await ImageUpload.create({
      user_id: user._id, upload_type: "pdf", status: "complete",
      storage_url: "s3:scans/secret/file.pdf",
    });

    const res = await request(app).get("/api/images").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body[0].storage_url).toBeUndefined();
  });

  test("pages through every scan, newest first, with no gaps or repeats (incl. same timestamps)", async () => {
    const { user, token } = await createPatientUser("3e");
    const base = new Date("2026-11-01T10:00:00Z").getTime();
    const docs = [];
    for (let i = 0; i < 25; i++) {
      // pairs share a timestamp to exercise the tie-breaker
      docs.push({ user_id: user._id, upload_type: "xray", status: "complete", createdAt: new Date(base + Math.floor(i / 2) * 60_000) });
    }
    await ImageUpload.insertMany(docs);
    const get = (q) => request(app).get(`/api/images${q}`).set("Authorization", `Bearer ${token}`);

    const first = await get("");
    expect(first.body).toHaveLength(20); // default page size, same as before

    const seen = [];
    let before = "";
    for (;;) {
      const res = await get(`?limit=10${before ? `&before=${before}` : ""}`);
      expect(res.status).toBe(200);
      seen.push(...res.body.map((r) => String(r.id)));
      if (res.body.length < 10) break;
      before = String(res.body.at(-1).id);
    }
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
    const created = await ImageUpload.find({ _id: { $in: seen } }).lean();
    const byId = Object.fromEntries(created.map((d) => [String(d._id), d.createdAt.getTime()]));
    for (let i = 1; i < seen.length; i++) expect(byId[seen[i - 1]]).toBeGreaterThanOrEqual(byId[seen[i]]);
  });

  test("bad paging input → 400; someone else's scan can't be used as the cursor", async () => {
    const { token } = await createPatientUser("3f");
    const { user: other } = await createPatientUser("3g");
    const theirs = await ImageUpload.create({ user_id: other._id, upload_type: "pdf", status: "complete" });
    expect((await request(app).get("/api/images?before=nope").set("Authorization", `Bearer ${token}`)).status).toBe(400);
    expect((await request(app).get(`/api/images?before=${theirs._id}`).set("Authorization", `Bearer ${token}`)).status).toBe(400);
    expect((await request(app).get("/api/images?limit=999").set("Authorization", `Bearer ${token}`)).status).toBe(200);
  });
});

// =============================================================================
// 4. Get single image status (GET /api/images/:id)
// =============================================================================
describe("GET /api/images/:id — getImageStatus", () => {
  test("owner retrieves their own record → 200", async () => {
    const { user, token } = await createPatientUser("4a");
    const record = await ImageUpload.create({
      user_id: user._id, upload_type: "pdf", status: "complete",
      analysis_result: { summary: "Normal" },
    });

    const res = await request(app)
      .get(`/api/images/${record._id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(record._id.toString());
    expect(res.body.status).toBe("complete");
    expect(res.body.analysis_result).toMatchObject({ summary: "Normal" });
  });

  test("different user's record → 404 (no information disclosure)", async () => {
    const { user: u1 }        = await createPatientUser("4b");
    const { token: token2 }   = await createPatientUser("4c");
    const record = await ImageUpload.create({
      user_id: u1._id, upload_type: "pdf", status: "complete",
    });

    const res = await request(app)
      .get(`/api/images/${record._id}`)
      .set("Authorization", `Bearer ${token2}`);

    // Returns 404 (not 403) — no information disclosure about whether the record exists
    expect(res.status).toBe(404);
  });

  test("nonexistent ID → 404", async () => {
    const { token } = await createPatientUser("4d");
    const res = await request(app)
      .get(`/api/images/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  test("invalid ObjectId → 400 from validateObjectId middleware", async () => {
    const { token } = await createPatientUser("4e");
    const res = await request(app)
      .get("/api/images/not-a-valid-id")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid ID/);
  });
});

// =============================================================================
// 5. listPatientImages (doctor/admin view of a patient's scan history)
// =============================================================================
describe("GET /api/images/patient/:patientId — listPatientImages", () => {
  test("an assigned doctor only sees scans from their own consultation, never the patient's private uploads", async () => {
    const { user: u1, patient: p1 } = await createPatientUser("5a");
    const { profile, token: docToken } = await createDoctorWithAssignment(p1);
    const appt = await Appointment.create({
      patient_id: p1._id, doctor_id: profile._id, assignment_id: new mongoose.Types.ObjectId(),
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "confirmed",
    });

    await ImageUpload.create({ user_id: u1._id, upload_type: "xray", status: "complete", original_filename: "private.jpg" });
    await ImageUpload.create({ user_id: u1._id, upload_type: "xray", status: "complete", original_filename: "chat.jpg", source: "chat", appointment_id: appt._id });
    await ImageUpload.create({ user_id: u1._id, upload_type: "xray", status: "complete", original_filename: "shared.jpg",
      shared_with: [{ appointment_id: appt._id, doctor_id: profile._id }] });
    await ImageUpload.create({ user_id: u1._id, upload_type: "xray", status: "complete", original_filename: "unshared.jpg",
      shared_with: [{ appointment_id: appt._id, doctor_id: profile._id, revoked_at: new Date() }] });

    const res = await request(app)
      .get(`/api/images/patient/${p1._id}`)
      .set("Authorization", `Bearer ${docToken}`);

    expect(res.status).toBe(200);
    expect(res.body.map((r) => r.original_filename).sort()).toEqual(["chat.jpg", "shared.jpg"]);
    expect(res.body[0].storage_url).toBeUndefined();
    expect(res.body[0].shared_with).toBeUndefined();
  });

  test("doctor without assignment → 403", async () => {
    const { patient: p1 } = await createPatientUser("5b");
    const unreId = new mongoose.Types.ObjectId();
    const unrelatedDoctor = await User.create({
      _id: unreId, name: "Unrelated", email: "unrelated@test.com", role: "doctor", provider_uid: unreId.toString(),
    });

    const res = await request(app)
      .get(`/api/images/patient/${p1._id}`)
      .set("Authorization", `Bearer ${makeToken(unrelatedDoctor._id)}`);

    expect(res.status).toBe(403);
  });

  test("patient cannot use this endpoint (doctor/admin only) → 403", async () => {
    const { patient: p1, token: t1 } = await createPatientUser("5c");

    const res = await request(app)
      .get(`/api/images/patient/${p1._id}`)
      .set("Authorization", `Bearer ${t1}`);

    expect(res.status).toBe(403);
  });

  test("invalid patientId ObjectId → 400", async () => {
    const dr2Id = new mongoose.Types.ObjectId();
    const unrelatedDoctor = await User.create({
      _id: dr2Id, name: "Dr2", email: "dr2@test.com", role: "doctor", provider_uid: dr2Id.toString(),
    });
    const profile = await DoctorProfile.create({
      user_id: unrelatedDoctor._id, pmdc_number: "PMDC-99", specialty: "X",
      name_as_per_cnic: "Dr2", father_name_as_per_cnic: "Test Father",
      gender: "male", location: { city: "X" }, contact: { phone: "0311", email: "dr2@test.com" },
      status: "verified",
    });

    const res = await request(app)
      .get("/api/images/patient/bad-id")
      .set("Authorization", `Bearer ${makeToken(unrelatedDoctor._id)}`);

    expect(res.status).toBe(400);
  });
});
