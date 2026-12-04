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
//  · firebase-admin/* — via jest.config.js moduleNameMapper stubs
//  · emailService — all five functions
//  · textractService.extractCnicFields — GPT-4o Vision
//  · cloudinary.uploader.upload — Cloudinary
//  · pmdcService.verifyDoctor — PMDC lookup
//  · @aws-sdk/client-rekognition — RekognitionClient + CompareFacesCommand
//  · axios (for CNIC image fetch in rekognitionService)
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

jest.mock("../config/cloudinary", () => ({
  uploader: {
    upload: jest.fn().mockResolvedValue({
      secure_url: "https://res.cloudinary.com/test/selfies/test-selfie.jpg",
      public_id:  "curesense/selfies/test-selfie",
    }),
  },
}));

// ── AWS Rekognition mock ──────────────────────────────────────────────────────
const mockSend = jest.fn();
jest.mock("@aws-sdk/client-rekognition", () => ({
  RekognitionClient:    jest.fn(() => ({ send: mockSend })),
  CompareFacesCommand:  jest.fn((params) => ({ ...params, _type: "CompareFacesCommand" })),
}));

// ── axios mock (used by rekognitionService to fetch CNIC from URL) ────────────
jest.mock("axios", () => ({
  get: jest.fn().mockResolvedValue({ data: Buffer.from("fake-cnic-bytes") }),
}));

const request  = require("supertest");
const mongoose = require("mongoose");
const jwt      = require("jsonwebtoken");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User               = require("../models/User");
const DoctorProfile      = require("../models/DoctorProfile");
const DoctorAvailability = require("../models/DoctorAvailability");

const makeToken = (userId) => jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: "1d" });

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
  cnic_image_url:          "https://res.cloudinary.com/test/cnic/test.jpg",
};

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
beforeEach(async () => {
  await clearDatabase();
  jest.clearAllMocks();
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
  test("happy path: returns selfie_url, similarity, confidence_band", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({
        selfie_image_base64: "FAKESELFIEBASE64",
        cnic_image_url:      "https://res.cloudinary.com/test/cnic/test.jpg",
      });

    expect(res.status).toBe(200);
    expect(res.body.selfie_url).toBe("https://res.cloudinary.com/test/selfies/test-selfie.jpg");
    expect(res.body.similarity).toBe(92);
    expect(res.body.confidence_band).toBe("high");
  });

  test("selfie uploaded to cloudinary/selfies folder", async () => {
    const cloudinary = require("../config/cloudinary");

    await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: "FAKEB64", cnic_image_url: "https://example.com/cnic.jpg" });

    expect(cloudinary.uploader.upload).toHaveBeenCalledWith(
      "data:image/jpeg;base64,FAKEB64",
      expect.objectContaining({ folder: "curesense/selfies" })
    );
  });

  test("missing selfie_image_base64 → 400", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ cnic_image_url: "https://example.com/cnic.jpg" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/selfie_image_base64/i);
  });

  test("missing cnic_image_url → 400", async () => {
    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: "FAKEB64" });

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
      .send({ selfie_image_base64: "FAKEB64", cnic_image_url: "https://example.com/cnic.jpg" });

    expect(res.status).toBe(200);
    expect(res.body.similarity).toBe(75);
    expect(res.body.confidence_band).toBe("medium");
  });

  test("no_match band returned when FaceMatches is empty", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [], UnmatchedFaces: [{}] });

    const res = await request(app)
      .post("/api/doctors/verify-selfie")
      .send({ selfie_image_base64: "FAKEB64", cnic_image_url: "https://example.com/cnic.jpg" });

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
    const result = await compareFaces("https://example.com/cnic.jpg", "FAKEB64");
    expect(result.confidence_band).toBe("high");
    expect(result.similarity).toBe(85);
  });

  test("similarity 70–84 → medium", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [{ Similarity: 72.3 }] });
    const result = await compareFaces("https://example.com/cnic.jpg", "FAKEB64");
    expect(result.confidence_band).toBe("medium");
    expect(result.similarity).toBe(72);
  });

  test("similarity < 70 → no_match", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [{ Similarity: 65.9 }] });
    const result = await compareFaces("https://example.com/cnic.jpg", "FAKEB64");
    expect(result.confidence_band).toBe("no_match");
    expect(result.similarity).toBe(66);
  });

  test("empty FaceMatches → no_match with similarity 0", async () => {
    mockSend.mockResolvedValueOnce({ FaceMatches: [] });
    const result = await compareFaces("https://example.com/cnic.jpg", "FAKEB64");
    expect(result.confidence_band).toBe("no_match");
    expect(result.similarity).toBe(0);
  });

  test("InvalidParameterException (no face detected) → no_match", async () => {
    const err = new Error("No face detected");
    err.name  = "InvalidParameterException";
    mockSend.mockRejectedValueOnce(err);

    const result = await compareFaces("https://example.com/cnic.jpg", "FAKEB64");
    expect(result.confidence_band).toBe("no_match");
    expect(result.similarity).toBe(0);
  });

  test("other AWS errors propagate", async () => {
    const err = new Error("Service unavailable");
    err.name  = "ServiceUnavailableException";
    mockSend.mockRejectedValueOnce(err);

    await expect(compareFaces("https://example.com/cnic.jpg", "FAKEB64")).rejects.toThrow("Service unavailable");
  });
});

// =============================================================================
// 3. POST /api/doctors/register — selfie fields persisted
// =============================================================================
describe("POST /api/doctors/register — selfie fields", () => {
  test("selfie_url, face_similarity_score, face_confidence_band saved to DoctorProfile", async () => {
    const body = {
      ...BASE_DOCTOR_BODY,
      selfie_url:           "https://res.cloudinary.com/test/selfies/abc.jpg",
      face_similarity_score: 92,
      face_confidence_band:  "high",
    };

    const res = await request(app).post("/api/doctors/register").send(body);
    expect(res.status).toBe(201);

    const profile = await DoctorProfile.findById(res.body.user.doctor_profile.id);
    expect(profile.selfie_url).toBe("https://res.cloudinary.com/test/selfies/abc.jpg");
    expect(profile.face_similarity_score).toBe(92);
    expect(profile.face_confidence_band).toBe("high");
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
