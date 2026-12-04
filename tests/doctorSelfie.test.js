// =============================================================================
// Backend/tests/doctorSelfie.test.js
//
// Coverage: selfie upload + AWS Rekognition face-comparison endpoint and
//           rekognitionService confidence band logic.
//
// Critical behaviours under test:
//  · POST /api/doctors/verify-selfie: happy path returns selfie_url + comparison
//  · POST /api/doctors/verify-selfie: 400 when selfie_image_base64 missing
//  · POST /api/doctors/verify-selfie: 400 when cnic_image_url missing
//  · rekognitionService: similarity >= 85 → band "high"
//  · rekognitionService: similarity 70–84 → band "medium"
//  · rekognitionService: similarity < 70 → band "no_match"
//  · rekognitionService: empty FaceMatches → band "no_match", similarity 0
//  · rekognitionService: Rekognition InvalidParameterException → no_match
//  · POST /api/doctors/register: saves selfie_url + score + band to DoctorProfile
//
// External deps mocked:
//  · emailService — all five functions
//  · textractService.extractCnicFields — GPT-4o Vision
//  · AWS S3 — in-memory stand-in (tests/s3Mock.js)
//  · pmdcService.verifyDoctor — PMDC lookup
//  · @aws-sdk/client-rekognition — RekognitionClient + CompareFacesCommand
// =============================================================================

process.env.JWT_SECRET     = "test_secret_for_jest";
process.env.AWS_REGION     = "ap-southeast-2";
process.env.AWS_ACCESS_KEY_ID     = "FAKEID";
process.env.AWS_SECRET_ACCESS_KEY = "FAKESECRET";

jest.mock("../services/emailService", () => ({
  sendVerificationLinkEmail:   jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLinkEmail:  jest.fn().mockResolvedValue(undefined),
  sendDoctorRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendDoctorApprovalEmail:     jest.fn().mockResolvedValue(undefined),
  sendDoctorRejectionEmail:    jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/pmdcService", () => ({
  verifyDoctor: jest.fn().mockResolvedValue({
    pmdc_found: false, confidence: 0, decision: "flagged", breakdown: {}, message: "mocked",
  }),
}));

jest.mock("../services/textractService", () => ({
  extractCnicFields: jest.fn().mockResolvedValue({
    name: "HASSAN RAHEEM", father_name: "ABDUL RAHEEM",
    cnic_number: "12345-6789012-3", expiry_date: "31-12-2030",
    confidence: { name: 1, father_name: 1, cnic_number: 1, expiry_date: 1 },
  }),
}));

jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

// ── AWS Rekognition mock ──────────────────────────────────────────────────────
const mockSend = jest.fn();
jest.mock("@aws-sdk/client-rekognition", () => ({
  RekognitionClient:    jest.fn(() => ({ send: mockSend })),
  CompareFacesCommand:  jest.fn((params) => ({ ...params, _type: "CompareFacesCommand" })),
  DetectFacesCommand:   jest.fn((params) => ({ ...params, _type: "DetectFacesCommand" })),
}));

const request  = require("supertest");
const mongoose = require("mongoose");
const jwt      = require("jsonwebtoken");

const s3  = require("./s3Mock");
const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User               = require("../models/User");
const DoctorProfile      = require("../models/DoctorProfile");
const DoctorAvailability = require("../models/DoctorAvailability");

const makeToken = (userId) => jwt.sign({ sub: String(userId), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

// The signed links /verify-cnic and /verify-selfie hand back to the web page
const S3_HOST     = "https://curesense-test.s3.ap-southeast-2.amazonaws.com";
const CNIC_LINK   = `${S3_HOST}/doctor-registrations/cnic/test.jpg?X-Amz-Signature=x`;
const SELFIE_LINK = `${S3_HOST}/doctor-registrations/selfies/abc.jpg?X-Amz-Signature=x`;
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]).toString("base64");

const BASE_DOCTOR_BODY = {
  firstName:               "Hassan",
  lastName:                "Raheem",
  name_as_per_cnic:        "Hassan Raheem",
  father_name_as_per_cnic: "Abdul Raheem",
  email:                   "hassan.selfie@example.com",
  phone:                   "0300-1234567",
  password:                "password1",
  confirmPassword:         "password1",
  pmdc_number:             "PMDC-SELFIE-001",
  specialty:               "Cardiologist",
  gender:                  "male",
  city:                    "Islamabad",
  cnic_image_url:          CNIC_LINK,
};

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
beforeEach(async () => {
  await clearDatabase();
  jest.clearAllMocks();
  s3.reset();
  s3.objects.set("doctor-registrations/cnic/test.jpg",   { body: Buffer.from("cnic"),   contentType: "image/jpeg" });
  s3.objects.set("doctor-registrations/selfies/abc.jpg", { body: Buffer.from("selfie"), contentType: "image/jpeg" });
  // Default Rekognition mock: 92% similarity (high band)
  mockSend.mockResolvedValue({
    FaceMatches: [{ Similarity: 92.4, Face: {} }],
    UnmatchedFaces: [],
  });
});

// =============================================================================
// 1. POST /api/doctors/verify-selfie — HTTP endpoint
// =============================================================================
describe("POST /api/doctors/verify-selfie", () => {
  test("happy path: returns a signed selfie link, similarity, confidence_band", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: JPG, cnic_image_url: CNIC_LINK });

    expect(res.status).toBe(200);
    expect(res.body.selfie_url).toMatch(/^https:\/\/curesense-test\.s3\.[^/]+\/doctor-registrations\/selfies\/[0-9a-f-]{36}\.jpg\?/);
    expect(res.body.similarity).toBe(92);
    expect(res.body.confidence_band).toBe("high");
  });

  test("Rekognition reads the CNIC straight from the bucket; selfie stored privately", async () => {
    await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: JPG, cnic_image_url: CNIC_LINK });

    const { CompareFacesCommand } = require("@aws-sdk/client-rekognition");
    const params = CompareFacesCommand.mock.calls[0][0];
    expect(params.SourceImage).toEqual({ S3Object: { Bucket: "curesense-test", Name: "doctor-registrations/cnic/test.jpg" } });
    expect(Buffer.isBuffer(params.TargetImage.Bytes)).toBe(true);
    const selfies = [...s3.objects.keys()].filter((k) => k.startsWith("doctor-registrations/selfies/") && !k.endsWith("abc.jpg"));
    expect(selfies).toHaveLength(1);
  });

  test("a CNIC link that isn't from this registration flow → 400, nothing compared", async () => {
    for (const cnic_image_url of ["https://example.com/cnic.jpg", `${S3_HOST}/doctors/other/cnic/x.jpg`]) {
      const res = await request(app).post("/api/doctors/verify-selfie").send({ selfie_image_base64: JPG, cnic_image_url });
      expect(res.status).toBe(400);
    }
    expect(mockSend).not.toHaveBeenCalled();
  });

  test("non-image selfie → 400", async () => {
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(16)]).toString("base64");
    const res = await request(app).post("/api/doctors/verify-selfie").send({ selfie_image_base64: pdf, cnic_image_url: CNIC_LINK });
    expect(res.status).toBe(400);
  });

  test("missing selfie_image_base64 → 400", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ cnic_image_url: CNIC_LINK });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/selfie_image_base64/i);
  });

  test("missing cnic_image_url → 400", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: JPG });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/cnic_image_url/i);
  });

  test("medium confidence band returned when similarity is 75", async () => {
    mockSend.mockResolvedValueOnce({
      FaceMatches: [{ Similarity: 75.0, Face: {} }],
      UnmatchedFaces: [],
    });

    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: JPG, cnic_image_url: CNIC_LINK });

    expect(res.status).toBe(200);
    expect(res.body.similarity).toBe(75);
    expect(res.body.confidence_band).toBe("medium");
  });

  test("no face in the selfie → endpoint returns reason so the page can say so", async () => {
    const err = Object.assign(new Error("Request has invalid parameters"), { name: "InvalidParameterException" });
    mockSend.mockRejectedValueOnce(err).mockResolvedValueOnce({ FaceDetails: [] });

    const res = await request(app).post("/api/doctors/verify-selfie").send({ selfie_image_base64: JPG, cnic_image_url: CNIC_LINK });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ similarity: 0, confidence_band: "no_match", reason: "no_face_in_selfie" });
  });

  test("no_match band returned when FaceMatches is empty", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [], UnmatchedFaces: [{}] });

    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: JPG, cnic_image_url: CNIC_LINK });

    expect(res.status).toBe(200);
    expect(res.body.similarity).toBe(0);
    expect(res.body.confidence_band).toBe("no_match");
  });
});

// =============================================================================
// 2. rekognitionService — confidence band logic (unit tests)
// =============================================================================
describe("rekognitionService.compareFaces — band thresholds", () => {
  const { compareFaces } = require("../services/rekognitionService");

  test("similarity >= 85 → high", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [{ Similarity: 85.0 }] });
    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result.confidence_band).toBe("high");
    expect(result.similarity).toBe(85);
  });

  test("similarity 70–84 → medium", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [{ Similarity: 72.3 }] });
    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result.confidence_band).toBe("medium");
    expect(result.similarity).toBe(72);
  });

  test("similarity < 70 → no_match", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [{ Similarity: 65.9 }] });
    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result.confidence_band).toBe("no_match");
    expect(result.similarity).toBe(66);
  });

  test("empty FaceMatches → no_match with similarity 0", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [] });
    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result.confidence_band).toBe("no_match");
    expect(result.similarity).toBe(0);
  });

  test("no face in the selfie → no_match with reason no_face_in_selfie", async () => {
    const err = Object.assign(new Error("Request has invalid parameters"), { name: "InvalidParameterException" });
    mockSend.mockRejectedValueOnce(err).mockResolvedValueOnce({ FaceDetails: [] });

    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result).toEqual({ similarity: 0, confidence_band: "no_match", reason: "no_face_in_selfie" });
  });

  test("face in the selfie but CompareFaces still invalid → the CNIC has no face", async () => {
    const err = Object.assign(new Error("Request has invalid parameters"), { name: "InvalidParameterException" });
    mockSend.mockRejectedValueOnce(err).mockResolvedValueOnce({ FaceDetails: [{}] });

    const result = await compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"));
    expect(result.reason).toBe("no_face_in_cnic");
  });

  test("access errors are real errors, not a 0% match", async () => {
    const err = Object.assign(new Error("Unable to get object metadata from S3"), { name: "InvalidS3ObjectException", $metadata: { httpStatusCode: 400 } });
    mockSend.mockRejectedValueOnce(err);
    await expect(compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"))).rejects.toThrow(/S3/);
  });

  test("other AWS errors propagate", async () => {
    const err = new Error("Service unavailable");
    err.name  = "ServiceUnavailableException";
    mockSend.mockRejectedValueOnce(err);

    await expect(compareFaces("s3:doctor-registrations/cnic/test.jpg", Buffer.from("selfie"))).rejects.toThrow("Service unavailable");
  });
});

// =============================================================================
// 3. POST /api/doctors/register — selfie fields persisted
// =============================================================================
describe("POST /api/doctors/register — selfie fields", () => {
  test("selfie moves to the doctor's folder; score and band saved", async () => {
    const body = {
      ...BASE_DOCTOR_BODY,
      selfie_url:            SELFIE_LINK,
      face_similarity_score: 92,
      face_confidence_band:  "high",
    };

    const res = await request(app).post("/api/doctors/register").send(body);
    expect(res.status).toBe(201);

    const profileId = res.body.user.doctor_profile.id;
    const profile = await DoctorProfile.findById(profileId);
    expect(profile.selfie_url).toBe(`s3:doctors/${profileId}/selfie/abc.jpg`);
    expect(s3.objects.has("doctor-registrations/selfies/abc.jpg")).toBe(false);
    expect(profile.face_similarity_score).toBe(92);
    expect(profile.face_confidence_band).toBe("high");
  });

  test("admin sees signed links for the CNIC and selfie", async () => {
    const res = await request(app).post("/api/doctors/register").send({ ...BASE_DOCTOR_BODY, selfie_url: SELFIE_LINK });
    const adminId = new mongoose.Types.ObjectId();
    await User.create({ _id: adminId, name: "Admin", email: "adm-selfie@t.com", role: "admin" });

    const list = await request(app).get("/api/doctors/admin/all").set("Authorization", `Bearer ${makeToken(adminId)}`);
    expect(list.status).toBe(200);
    const doc = list.body.results.find((d) => String(d._id) === res.body.user.doctor_profile.id);
    expect(doc.cnic_image_url).toMatch(/^https:\/\/curesense-test\.s3\..*\/cnic\/test\.jpg\?/);
    expect(doc.selfie_url).toMatch(/^https:\/\/curesense-test\.s3\..*\/selfie\/abc\.jpg\?/);
  });

  test("selfie fields are null/empty when omitted (optional for existing doctors)", async () => {
    const res = await request(app).post("/api/doctors/register").send(BASE_DOCTOR_BODY);
    expect(res.status).toBe(201);

    const profile = await DoctorProfile.findById(res.body.user.doctor_profile.id);
    expect(profile.selfie_url).toBe("");
    expect(profile.face_similarity_score).toBeNull();
    expect(profile.face_confidence_band).toBeNull();
  });
});
