// =============================================================================
// Backend/tests/profilePhotos.test.js — PUT/DELETE /api/auth/me/photo (any role)
//   · patients store it on Patient (what doctors/admins see), admins on User
//   · /api/auth/me returns photo_url for every role
//   · doctors' case lists include the patient's photo
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("../config/cloudinary", () => ({ uploader: { upload: jest.fn() } }));

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app = require("../app");
const cloudinary = require("../config/cloudinary");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString("base64");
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
  test("upload stores it on the Patient record and /me returns it", async () => {
    cloudinary.uploader.upload.mockResolvedValue({ secure_url: "https://cdn/p.png" });
    const { user, patient } = await patientUser();

    const res = await put(user, { image_base64: PNG });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ photo_url: "https://cdn/p.png" });
    expect(cloudinary.uploader.upload.mock.calls[0][1]).toMatchObject({ folder: "curesense/patient_photos", public_id: String(patient._id) });
    expect((await Patient.findById(patient._id)).profile_photo_url).toBe("https://cdn/p.png");

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(user._id));
    expect(me.body.photo_url).toBe("https://cdn/p.png");
  });

  test("remove clears it", async () => {
    const { user, patient } = await patientUser();
    await Patient.updateOne({ _id: patient._id }, { profile_photo_url: "https://cdn/old.png" });
    const res = await request(app).delete("/api/auth/me/photo").set("Authorization", auth(user._id));
    expect(res.body).toEqual({ photo_url: "" });
    expect((await Patient.findById(patient._id)).profile_photo_url).toBe("");
  });

  test("non-images are refused before upload", async () => {
    const { user } = await patientUser();
    const res = await put(user, { image_base64: PDF });
    expect(res.status).toBe(400);
    expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
  });

  test("doctor's case list includes the patient's photo", async () => {
    const { patient } = await patientUser();
    await Patient.updateOne({ _id: patient._id }, { profile_photo_url: "https://cdn/p.png" });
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
    expect(list[0].patient_id.profile_photo_url).toBe("https://cdn/p.png");
  });
});

describe("profile photo — admin", () => {
  test("upload stores it on the admin's User record", async () => {
    cloudinary.uploader.upload.mockResolvedValue({ secure_url: "https://cdn/a.png" });
    const admin = await adminUser();
    const res = await put(admin, { image_base64: PNG });
    expect(res.body).toEqual({ photo_url: "https://cdn/a.png" });
    expect(cloudinary.uploader.upload.mock.calls[0][1]).toMatchObject({ folder: "curesense/admin_photos", public_id: String(admin._id) });
    expect((await User.findById(admin._id)).photo_url).toBe("https://cdn/a.png");

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(admin._id));
    expect(me.body.photo_url).toBe("https://cdn/a.png");
  });

  test("upload failure → 502, nothing saved", async () => {
    cloudinary.uploader.upload.mockRejectedValue(new Error("down"));
    const admin = await adminUser();
    expect((await put(admin, { image_base64: PNG })).status).toBe(502);
    expect((await User.findById(admin._id)).photo_url).toBe("");
  });

  test("login required", async () => {
    expect((await request(app).put("/api/auth/me/photo").send({ image_base64: PNG })).status).toBe(401);
  });
});
