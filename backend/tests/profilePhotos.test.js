// =============================================================================
// Backend/tests/profilePhotos.test.js — PUT/DELETE /api/auth/me/photo (any role)
//   · patients store it on Patient (what doctors/admins see), admins on User
//   · /api/auth/me returns photo_url for every role
//   · doctors' case lists include the patient's photo
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const sharp = require("sharp");
const s3  = require("./s3Mock");
const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
let PNG;
beforeAll(async () => {
  PNG = (await sharp({ create: { width: 300, height: 500, channels: 3, background: "#22aa55" } }).png().toBuffer()).toString("base64");
});
const SIGNED = /^https:\/\/curesense-test\.s3\..*X-Amz-Signature=/;
const PDF = Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(32)]).toString("base64");

let seq = 0;
async function patientUser() {
  seq += 1;
  const patient = await Patient.create({ name: "Ali Khan", contact: { email: `pp${seq}@t.com` } });
  const _id = new mongoose.Types.ObjectId();
  const user = await User.create({ _id, name: "Ali Khan", email: `pp${seq}@t.com`, role: "patient", patient_id: patient._id, provider_uid: _id.toString() });
  return { user, patient };
}
async function adminUser() {
  seq += 1;
  const _id = new mongoose.Types.ObjectId();
  return User.create({ _id, name: "Hira Admin", email: `pa${seq}@t.com`, role: "admin", provider_uid: _id.toString() });
}
const put = (u, body) => request(app).put("/api/auth/me/photo").set("Authorization", auth(u._id)).send(body);

describe("profile photo — patient", () => {
  test("upload stores it on the Patient record and /me returns a signed link", async () => {
    const { user, patient } = await patientUser();

    const res = await put(user, { image_base64: PNG });
    expect(res.status).toBe(200);
    expect(res.body.photo_url).toMatch(SIGNED);
    const ref = (await Patient.findById(patient._id)).profile_photo_url;
    expect(ref).toMatch(new RegExp(`^s3:patients/${patient._id}/photo/`));
    expect(s3.objectFor(ref).contentType).toBe("image/jpeg");

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(user._id));
    expect(me.body.photo_url).toMatch(SIGNED);
  });

  test("remove clears it and deletes the file", async () => {
    const { user, patient } = await patientUser();
    await put(user, { image_base64: PNG });
    const ref = (await Patient.findById(patient._id)).profile_photo_url;
    const res = await request(app).delete("/api/auth/me/photo").set("Authorization", auth(user._id));
    expect(res.body).toEqual({ photo_url: "" });
    expect((await Patient.findById(patient._id)).profile_photo_url).toBe("");
    expect(s3.objectFor(ref)).toBeUndefined();
  });

  test("non-images are refused before upload", async () => {
    const { user } = await patientUser();
    const res = await put(user, { image_base64: PDF });
    expect(res.status).toBe(400);
    expect(s3.objects.size).toBe(0);
  });

  test("doctor's case list includes the patient's photo", async () => {
    const { patient } = await patientUser();
    await Patient.updateOne({ _id: patient._id }, { profile_photo_url: "s3:patients/p/photo/p.jpg" });
    const did = new mongoose.Types.ObjectId();
    await User.create({ _id: did, name: "Dr. B", email: "db@t.com", role: "doctor", provider_uid: did.toString() });
    const doctor = await DoctorProfile.create({
      user_id: did, pmdc_number: "PP-1", name_as_per_cnic: "B", father_name_as_per_cnic: "F", specialty: "Cardiology",
      gender: "male", location: { city: "Lahore" }, contact: { phone: "0", email: "db@t.com" }, status: "verified",
    });
    const a = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doctor._id, status: "active" });
    await Appointment.create({
      patient_id: patient._id, doctor_id: doctor._id, assignment_id: a._id,
      requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" }, status: "confirmed",
    });
    const res = await request(app).get("/api/appointments/doctor").set("Authorization", auth(did));
    expect(res.status).toBe(200);
    const list = Array.isArray(res.body) ? res.body : res.body.results;
    expect(list[0].patient_id.profile_photo_url).toMatch(SIGNED);
  });
});

describe("profile photo — admin", () => {
  test("upload stores it on the admin's User record", async () => {
    const admin = await adminUser();
    const res = await put(admin, { image_base64: PNG });
    expect(res.body.photo_url).toMatch(SIGNED);
    expect((await User.findById(admin._id)).photo_url).toMatch(new RegExp(`^s3:users/${admin._id}/photo/`));

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(admin._id));
    expect(me.body.photo_url).toMatch(SIGNED);
  });

  test("upload failure → 502, nothing saved", async () => {
    s3.failures.put = new Error("down");
    const admin = await adminUser();
    expect((await put(admin, { image_base64: PNG })).status).toBe(502);
    expect((await User.findById(admin._id)).photo_url).toBe("");
  });

  test("login required", async () => {
    expect((await request(app).put("/api/auth/me/photo").send({ image_base64: PNG })).status).toBe(401);
  });
});
