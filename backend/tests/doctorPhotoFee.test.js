// =============================================================================
// Backend/tests/doctorPhotoFee.test.js
//   · doctor profile photo (PUT / DELETE /api/doctors/me/photo)
//   · custom fee range + rating thresholds in GET /api/doctors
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
const User          = require("../models/User");
const DoctorProfile = require("../models/DoctorProfile");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.clearAllMocks(); s3.reset(); });

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;

// Real (tiny) images in each accepted format, base64-encoded
let PNG, JPG, WEBP;
const PDF = Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(32)]).toString("base64");
beforeAll(async () => {
  const img = () => sharp({ create: { width: 600, height: 300, channels: 3, background: "#3366cc" } });
  PNG  = (await img().png().toBuffer()).toString("base64");
  JPG  = (await img().jpeg().toBuffer()).toString("base64");
  WEBP = (await img().webp().toBuffer()).toString("base64");
});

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
  test("upload stores a private 400×400 JPEG and returns a signed link", async () => {
    const { user, profile } = await makeDoctor();

    const res = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    expect(res.status).toBe(200);
    expect(res.body.profile_photo_url).toMatch(/^https:\/\/curesense-test\.s3\..*X-Amz-Signature=/);

    const ref = (await DoctorProfile.findById(profile._id)).profile_photo_url;
    expect(ref).toMatch(new RegExp(`^s3:doctors/${profile._id}/photo/[0-9a-f-]{36}\\.jpg$`));
    const stored = s3.objectFor(ref);
    expect(stored.contentType).toBe("image/jpeg");
    expect(await sharp(stored.body).metadata()).toMatchObject({ width: 400, height: 400, format: "jpeg" });
  });

  test("replacing the photo deletes the old file", async () => {
    const { user, profile } = await makeDoctor();
    await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    const first = (await DoctorProfile.findById(profile._id)).profile_photo_url;
    await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: JPG });
    const second = (await DoctorProfile.findById(profile._id)).profile_photo_url;
    expect(second).not.toBe(first);
    expect(s3.objectFor(first)).toBeUndefined();
    expect(s3.objectFor(second)).toBeDefined();
  });

  test("accepts JPG and WebP, and data-URI prefixes", async () => {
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

    const corrupt = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64)]).toString("base64");
    expect((await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: corrupt })).status).toBe(400);

    expect((await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({})).status).toBe(400);
    expect(s3.objects.size).toBe(0);
  });

  test("upload failure → 502, nothing saved", async () => {
    s3.failures.put = new Error("network");
    const { user, profile } = await makeDoctor();
    const res = await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    expect(res.status).toBe(502);
    expect((await DoctorProfile.findById(profile._id)).profile_photo_url).toBe("");
  });

  test("remove photo deletes the file", async () => {
    const { user, profile } = await makeDoctor();
    await request(app).put("/api/doctors/me/photo").set("Authorization", auth(user._id)).send({ image_base64: PNG });
    const ref = (await DoctorProfile.findById(profile._id)).profile_photo_url;

    const res = await request(app).delete("/api/doctors/me/photo").set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect((await DoctorProfile.findById(profile._id)).profile_photo_url).toBe("");
    expect(s3.objectFor(ref)).toBeUndefined();
  });

  test("only doctors; photo shows as a signed link in search results and /auth/me", async () => {
    const { user, profile } = await makeDoctor();
    await DoctorProfile.updateOne({ _id: profile._id }, { profile_photo_url: "s3:doctors/x/photo/p.jpg" });

    const pid = new mongoose.Types.ObjectId();
    await User.create({ _id: pid, name: "Pat", email: "pat-ph@t.com", role: "patient", provider_uid: pid.toString() });
    expect((await request(app).put("/api/doctors/me/photo").set("Authorization", auth(pid)).send({ image_base64: PNG })).status).toBe(403);

    const signed = "https://curesense-test.s3.ap-southeast-2.amazonaws.com/doctors/x/photo/p.jpg?X-Amz-Expires=3600&X-Amz-Signature=test";
    const search = await request(app).get("/api/doctors");
    expect(search.body.results[0].profile_photo_url).toBe(signed);

    const me = await request(app).get("/api/auth/me").set("Authorization", auth(user._id));
    expect(me.body.doctor_profile.photo_url).toBe(signed);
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
