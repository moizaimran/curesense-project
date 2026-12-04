// =============================================================================
// Backend/tests/doctorPhotoFee.test.js
//   · doctor profile photo (PUT / DELETE /api/doctors/me/photo)
//   · custom fee range + rating thresholds in GET /api/doctors
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("../config/cloudinary", () => ({
  uploader: { upload: jest.fn() },
}));

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app = require("../app");
const cloudinary = require("../config/cloudinary");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User          = require("../models/User");
const DoctorProfile = require("../models/DoctorProfile");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;

// Smallest valid headers for each format, base64-encoded
const PNG  = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString("base64");
const JPG  = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]).toString("base64");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(24)]).toString("base64");
const PDF  = Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(32)]).toString("base64");

let seq = 0;
async function makeDoctor({ name = "Dr Test", fee = 0, rating = null } = {}) {
  seq += 1;
  const _id = new mongoose.Types.ObjectId();
  const user = await User.create({ _id, name, email: `ph${seq}@t.com`, role: "doctor", provider_uid: _id.toString() });
  const profile = await DoctorProfile.create({
    user_id: _id, pmdc_number: `PH-${seq}`, name_as_per_cnic: name, father_name_as_per_cnic: "F",
    specialty: "Cardiology", gender: "male", location: { city: "Lahore" }, contact: { phone: "0", email: `ph${seq}@t.com` },
    status: "verified", consultation_fee: fee, ...(rating ? { rating } : {}),
  });
  return { user, profile };
}

describe("doctor profile photo", () => {
  test("upload stores the Cloudinary URL, square-cropped, one photo per doctor", async () => {
    cloudinary.uploader.upload.mockResolvedValue({ secure_url: "https://res.cloudinary.com/x/doctor.png" });
    const { user, profile } = await makeDoctor();

    const res = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    expect(res.status).toBe(200);
    expect(res.body.profile_photo_url).toBe("https://res.cloudinary.com/x/doctor.png");
    expect((await DoctorProfile.findById(profile._id)).profile_photo_url).toBe("https://res.cloudinary.com/x/doctor.png");

    const [dataUri, opts] = cloudinary.uploader.upload.mock.calls[0];
    expect(dataUri.startsWith("data:image/png;base64,")).toBe(true);
    expect(opts).toMatchObject({ folder: "curesense/doctor_photos", public_id: String(profile._id), overwrite: true });
    expect(opts.transformation[0]).toMatchObject({ width: 400, height: 400, crop: "fill" });
  });

  test("accepts JPG and WebP, and data-URI prefixes", async () => {
    cloudinary.uploader.upload.mockResolvedValue({ secure_url: "https://cdn/p.jpg" });
    const { user } = await makeDoctor();
    for (const img of [JPG, `data:image/webp;base64,${WEBP}`]) {
      const res = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: img });
      expect(res.status).toBe(200);
    }
  });

  test("rejects non-images (by content, not by the claimed type) and oversized files", async () => {
    const { user } = await makeDoctor();
    const pdf = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id))
      .send({ image_base64: `data:image/png;base64,${PDF}` });
    expect(pdf.status).toBe(400);

    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(3.2 * 1024 * 1024)]).toString("base64");
    const tooBig = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: big });
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error).toMatch(/3 MB/);

    expect((await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({})).status).toBe(400);
    expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
  });

  test("upload failure → 502, nothing saved", async () => {
    cloudinary.uploader.upload.mockRejectedValue(new Error("network"));
    const { user, profile } = await makeDoctor();
    const res = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    expect(res.status).toBe(502);
    expect((await DoctorProfile.findById(profile._id)).profile_photo_url).toBe("");
  });

  test("remove photo", async () => {
    const { user, profile } = await makeDoctor();
    await DoctorProfile.updateOne({ _id: profile._id }, { profile_photo_url: "https://cdn/p.jpg" });
    const res = await request(app).delete("/api/doctors/me/photo").set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect((await DoctorProfile.findById(profile._id)).profile_photo_url).toBe("");
  });

  test("only doctors; photo shows in search results and /auth/me", async () => {
    const { user, profile } = await makeDoctor();
    await DoctorProfile.updateOne({ _id: profile._id }, { profile_photo_url: "https://cdn/p.jpg" });

    const pid = new mongoose.Types.ObjectId();
    await User.create({ _id: pid, name: "Pat", email: "pat-ph@t.com", role: "patient", provider_uid: pid.toString() });
    expect((await request(app).put("/api/doctors/me/photo").set("Authorization", auth(pid)).send({ image_base64: PNG })).status).toBe(403);

    const search = await request(app).get("/api/doctors");
    expect(search.body.results[0].profile_photo_url).toBe("https://cdn/p.jpg");

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(user._id));
    expect(me.body.doctor_profile.photo_url).toBe("https://cdn/p.jpg");
  });
});

describe("custom fee range + rating thresholds", () => {
  async function seed() {
    await makeDoctor({ name: "Cheap", fee: 500, rating: { average: 5, count: 3 } });
    await makeDoctor({ name: "Mid", fee: 1500, rating: { average: 4.2, count: 8 } });
    await makeDoctor({ name: "Pricey", fee: 4000, rating: { average: 2.5, count: 2 } });
    await makeDoctor({ name: "Free", fee: 0 });
  }
  const names = async (qs) => (await request(app).get(`/api/doctors?sort=fee_low&${qs}`)).body.results.map((d) => d.user_id.name);

  test("min and/or max fee", async () => {
    await seed();
    expect(await names("min_fee=1000&max_fee=2000")).toEqual(["Mid"]);
    expect(await names("min_fee=1500")).toEqual(["Mid", "Pricey"]);
    expect(await names("max_fee=500")).toEqual(["Free", "Cheap"]);
  });

  test("invalid fee ranges → 400", async () => {
    expect((await request(app).get("/api/doctors?min_fee=3000&max_fee=1000")).status).toBe(400);
    expect((await request(app).get("/api/doctors?min_fee=-5")).status).toBe(400);
    expect((await request(app).get("/api/doctors?max_fee=abc")).status).toBe(400);
  });

  test("5 stars, 4 & up, 2 & up", async () => {
    await seed();
    expect(await names("min_rating=5")).toEqual(["Cheap"]);
    expect(await names("min_rating=4")).toEqual(["Cheap", "Mid"]);
    expect(await names("min_rating=2")).toEqual(["Cheap", "Mid", "Pricey"]);
  });
});
