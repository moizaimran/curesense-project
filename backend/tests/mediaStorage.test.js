// =============================================================================
// Backend/tests/mediaStorage.test.js — private S3 media storage
//   · storageService: content-type sniffing, client-value → reference checks
//   · signMedia: only known media fields are signed (never user-typed text)
//   · voice recordings (/transcribe), test results, scans: stored privately,
//     typed by their bytes, returned as expiring signed links
// =============================================================================

process.env.JWT_SECRET     = "test_secret_for_jest";
process.env.AI_SERVICE_URL = "http://mock-ai-service";

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

jest.mock("openai", () => {
  const client = { audio: { transcriptions: { create: jest.fn().mockResolvedValue({ text: "I have a headache" }) } } };
  const OpenAI = jest.fn(() => client);
  OpenAI.OpenAI = OpenAI;
  OpenAI.toFile = jest.fn(async (buf) => buf);
  return OpenAI;
});

jest.mock("axios", () => ({
  post: jest.fn().mockResolvedValue({ status: 200, data: { summary: "Mock analysis", key_findings: [], recommendations: [] } }),
}));

const request  = require("supertest");
const express  = require("express");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const s3  = require("./s3Mock");
const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const storage = require("../services/storageService");
const { signMedia } = require("../middleware/signMedia");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");
const Session                 = require("../models/Session");
const ImageUpload             = require("../models/ImageUpload");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const auth   = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const SIGNED = /^https:\/\/curesense-test\.s3\.ap-southeast-2\.amazonaws\.com\/.+\?X-Amz-Expires=3600&X-Amz-Signature=/;

const bytes = {
  png:  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]),
  jpg:  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]),
  pdf:  Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(32)]),
  m4a:  Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypM4A "), Buffer.alloc(32)]),
  html: Buffer.from("<html><script>alert(1)</script></html>"),
};

let seq = 0;
async function patientUser() {
  seq += 1;
  const patient = await Patient.create({ name: "Ali", contact: { email: `ms${seq}@t.com` } });
  const _id = new mongoose.Types.ObjectId();
  const user = await User.create({ _id, name: "Ali", email: `ms${seq}@t.com`, role: "patient", patient_id: patient._id });
  return { user, patient };
}

// =============================================================================
// storageService
// =============================================================================
describe("storageService", () => {
  test("content type comes from the bytes", () => {
    expect(storage.sniffContentType(bytes.png)).toBe("image/png");
    expect(storage.sniffContentType(bytes.jpg)).toBe("image/jpeg");
    expect(storage.sniffContentType(bytes.pdf)).toBe("application/pdf");
    expect(storage.sniffContentType(bytes.m4a)).toBe("audio/mp4");
    expect(storage.sniffContentType(bytes.html)).toBe("application/octet-stream");
  });

  test("putObject stores privately under the folder with a random name", async () => {
    const ref = await storage.putObject("patients/p1/photo", bytes.png);
    expect(ref).toMatch(/^s3:patients\/p1\/photo\/[0-9a-f-]{36}\.png$/);
    expect(s3.objectFor(ref)).toMatchObject({ contentType: "image/png", contentDisposition: "inline" });
  });

  test("unknown file types are served as downloads, never inline", async () => {
    const ref = await storage.putObject("x", bytes.html);
    expect(s3.objectFor(ref)).toMatchObject({ contentType: "application/octet-stream", contentDisposition: "attachment" });
  });

  test("refFromClientValue only accepts our bucket and the expected folder", () => {
    const host = "https://curesense-test.s3.ap-southeast-2.amazonaws.com";
    expect(storage.refFromClientValue(`${host}/sessions/s1/voice/a.m4a?X-Amz-Signature=x`, "sessions/s1/voice/")).toBe("s3:sessions/s1/voice/a.m4a");
    expect(storage.refFromClientValue("s3:sessions/s1/voice/a.m4a", "sessions/s1/voice/")).toBe("s3:sessions/s1/voice/a.m4a");
    expect(storage.refFromClientValue(`${host}/sessions/s2/voice/a.m4a`, "sessions/s1/voice/")).toBeNull();
    expect(storage.refFromClientValue("https://other-bucket.s3.ap-southeast-2.amazonaws.com/sessions/s1/voice/a.m4a", "sessions/s1/voice/")).toBeNull();
    expect(storage.refFromClientValue(`http://curesense-test.s3.ap-southeast-2.amazonaws.com/sessions/s1/voice/a.m4a`, "sessions/s1/voice/")).toBeNull();
    expect(storage.refFromClientValue("s3:sessions/s1/voice/../../../doctors/d/cnic/x.jpg", "sessions/s1/voice/")).toBeNull();
    expect(storage.refFromClientValue({ $ne: null }, "sessions/s1/voice/")).toBeNull();
  });

  test("signed links are reused while fresh (lets browsers cache images)", async () => {
    const a = await storage.signedUrl("s3:k/one.jpg");
    const b = await storage.signedUrl("s3:k/one.jpg");
    expect(a).toBe(b);
    expect(await storage.signedUrl("https://legacy.example/x.jpg")).toBe("https://legacy.example/x.jpg");
    expect(await storage.signedUrl("")).toBe("");
  });
});

// =============================================================================
// signMedia middleware
// =============================================================================
describe("signMedia", () => {
  const mini = express();
  mini.use(signMedia);
  mini.get("/doc", (req, res) => res.json({
    photo_url: "s3:users/u/photo/a.jpg",
    message:   "s3:doctors/d/cnic/x.jpg",             // text a user typed — must stay as-is
    other_url: "s3:doctors/d/cnic/x.jpg",             // not a media field
    queries:   [{ text: "hi", attachment_url: "s3:scans/r/x.png" }],
    nested:    { patient_id: { profile_photo_url: "s3:patients/p/photo/b.jpg" } },
    legacy:    { file_url: "https://res.cloudinary.com/old.pdf" },
  }));
  mini.get("/plain", (req, res) => res.json({ ok: true }));

  test("signs only known media fields, at any depth", async () => {
    const res = await request(mini).get("/doc");
    expect(res.body.photo_url).toMatch(SIGNED);
    expect(res.body.queries[0].attachment_url).toMatch(SIGNED);
    expect(res.body.nested.patient_id.profile_photo_url).toMatch(SIGNED);
    expect(res.body.message).toBe("s3:doctors/d/cnic/x.jpg");
    expect(res.body.other_url).toBe("s3:doctors/d/cnic/x.jpg");
    expect(res.body.legacy.file_url).toBe("https://res.cloudinary.com/old.pdf");
  });

  test("responses without media pass through untouched", async () => {
    expect((await request(mini).get("/plain")).body).toEqual({ ok: true });
  });
});

// =============================================================================
// Voice recordings — POST /api/sessions/:id/transcribe
// =============================================================================
describe("voice recordings", () => {
  test("stored under the session's folder as audio, returned as a signed link", async () => {
    const { user, patient } = await patientUser();
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app).post(`/api/sessions/${session._id}/transcribe`)
      .set("Authorization", auth(user._id))
      .send({ patient_audio_base64: bytes.m4a.toString("base64"), mime_type: "text/html" });

    expect(res.status).toBe(200);
    expect(res.body.transcribedText).toBe("I have a headache");
    expect(res.body.audioUrl).toMatch(SIGNED);
    const [key] = [...s3.objects.keys()];
    expect(key).toMatch(new RegExp(`^sessions/${session._id}/voice/[0-9a-f-]{36}\\.m4a$`));
    expect(s3.objects.get(key).contentType).toBe("audio/mp4"); // not the client's "text/html"
  });

  test("non-audio is refused", async () => {
    const { user, patient } = await patientUser();
    const session = await Session.create({ patient_id: patient._id });
    const res = await request(app).post(`/api/sessions/${session._id}/transcribe`)
      .set("Authorization", auth(user._id))
      .send({ patient_audio_base64: bytes.html.toString("base64") });
    expect(res.status).toBe(400);
    expect(s3.objects.size).toBe(0);
  });

  test("another patient can't upload into someone else's session", async () => {
    const { patient } = await patientUser();
    const { user: other } = await patientUser();
    const session = await Session.create({ patient_id: patient._id });
    const res = await request(app).post(`/api/sessions/${session._id}/transcribe`)
      .set("Authorization", auth(other._id))
      .send({ patient_audio_base64: bytes.m4a.toString("base64") });
    expect(res.status).toBe(403);
    expect(s3.objects.size).toBe(0);
  });
});

// =============================================================================
// Test results — POST /api/appointments/:id/test-uploads
// =============================================================================
describe("test result uploads", () => {
  async function scenario() {
    const { user, patient } = await patientUser();
    const did = new mongoose.Types.ObjectId();
    await User.create({ _id: did, name: "Dr. T", email: `dt${seq}@t.com`, role: "doctor" });
    const doctor = await DoctorProfile.create({
      user_id: did, pmdc_number: `MS-${seq}`, name_as_per_cnic: "T", father_name_as_per_cnic: "F", specialty: "Cardiologist",
      gender: "male", location: { city: "Lahore" }, contact: { phone: "0", email: `dt${seq}@t.com` }, status: "verified",
    });
    const a = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doctor._id, status: "active" });
    const appt = await Appointment.create({
      patient_id: patient._id, doctor_id: doctor._id, assignment_id: a._id,
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "confirmed",
    });
    return { user, appt, doctorUserId: did };
  }

  test("stored under the appointment, typed by its bytes; doctor gets a signed link", async () => {
    const { user, appt, doctorUserId } = await scenario();

    const res = await request(app).post(`/api/appointments/${appt._id}/test-uploads`)
      .set("Authorization", auth(user._id))
      .send({ file_base64: bytes.png.toString("base64"), mime_type: "application/pdf", test_name: "CBC" });

    expect(res.status).toBe(201);
    expect(res.body.upload.file_url).toMatch(SIGNED);
    expect(res.body.upload.file_type).toBe("image");
    const stored = (await Appointment.findById(appt._id)).test_uploads[0].file_url;
    expect(stored).toMatch(new RegExp(`^s3:appointments/${appt._id}/tests/[0-9a-f-]{36}\\.png$`));
    expect(s3.objectFor(stored).contentType).toBe("image/png");

    const asDoctor = await request(app).get(`/api/appointments/${appt._id}`).set("Authorization", auth(doctorUserId));
    expect(asDoctor.status).toBe(200);
    expect(asDoctor.body.test_uploads[0].file_url).toMatch(SIGNED);
  });

  test("a patient who doesn't own the appointment can't see its files", async () => {
    const { appt } = await scenario();
    const { user: stranger } = await patientUser();
    const res = await request(app).get(`/api/appointments/${appt._id}`).set("Authorization", auth(stranger._id));
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toMatch(/amazonaws/);
  });

  test("upload failure → 502, nothing saved", async () => {
    const { user, appt } = await scenario();
    s3.failures.put = new Error("down");
    const res = await request(app).post(`/api/appointments/${appt._id}/test-uploads`)
      .set("Authorization", auth(user._id))
      .send({ file_base64: bytes.pdf.toString("base64") });
    expect(res.status).toBe(502);
    expect((await Appointment.findById(appt._id)).test_uploads).toHaveLength(0);
  });
});

// =============================================================================
// Scans — POST /api/images (background storage)
// =============================================================================
describe("scan uploads", () => {
  test("the original file is stored under scans/<record id>/ and never returned", async () => {
    const { user } = await patientUser();
    const res = await request(app).post("/api/images").set("Authorization", auth(user._id))
      .send({ file_base64: bytes.pdf.toString("base64"), upload_type: "pdf", original_filename: "labs.pdf" });
    expect(res.status).toBe(202);

    let record;
    for (let i = 0; i < 50 && !record?.storage_url; i++) {
      await new Promise((r) => setTimeout(r, 20));
      record = await ImageUpload.findById(res.body.id);
    }
    expect(record.storage_url).toMatch(new RegExp(`^s3:scans/${res.body.id}/[0-9a-f-]{36}\\.pdf$`));
    expect(s3.objectFor(record.storage_url).contentType).toBe("application/pdf");

    const list = await request(app).get("/api/images").set("Authorization", auth(user._id));
    expect(JSON.stringify(list.body)).not.toMatch(/storage_url|amazonaws/);
  });
});
