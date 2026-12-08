// =============================================================================
// Backend/tests/session.test.js
//
// Coverage: sessionController (createSession, getSession, getSessionsForPatient,
//           softDeleteSession, processTurn)
//
// Critical behaviors under test:
//  · Only patients can create sessions / process turns (authorize("patient")).
//  · Session access follows canAccessPatient — doctor needs active assignment.
//  · Soft delete is patient-only at route level (Phase-1 fix); cascades to Report.
//  · processTurn guards: wrong patient, ended session, 48h abandonment, text length.
//  · processTurn happy path and completion path (Flask calls mocked via axios).
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";
process.env.AI_SERVICE_URL = "http://mock-ai-service";

// Mock axios before any modules that use it are loaded
jest.mock("@aws-sdk/client-s3",            () => require("./s3Mock").clientModule);
jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);

jest.mock("axios", () => ({
  post: jest.fn(),
}));

jest.mock("openai", () => ({ OpenAI: jest.fn() }));

jest.mock("../services/dischargeSummaryService", () => ({
  getPatientHistory: jest.fn().mockResolvedValue([]),
}));

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");
const axios    = require("axios");
const { OpenAI } = require("openai");
const dischargeSvc = require("../services/dischargeSummaryService");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const DoctorAvailability      = require("../models/DoctorAvailability");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Session                 = require("../models/Session");
const Report                  = require("../models/Report");

// ── Helpers ───────────────────────────────────────────────────────────────────

const makeToken = (userId) =>
  jwt.sign({ sub: String(userId), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

async function buildPatientUser(suffix = "") {
  const email  = `patient${suffix}@test.com`;
  const uid    = new mongoose.Types.ObjectId();
  const user   = await User.create({
    _id: uid, name: `Patient ${suffix}`, email, role: "patient", provider_uid: uid.toString(),
  });
  const patient = await Patient.create({
    name: `Patient ${suffix}`, dob: new Date("1990-01-01"), gender: "male",
    contact: { email },
  });
  await User.updateOne({ _id: user._id }, { $set: { patient_id: patient._id } });
  const userFull = await User.findById(user._id);
  return { user: userFull, patient, token: makeToken(user._id) };
}

async function buildDoctorUser(status = "verified", suffix = "") {
  const email = `doctor${suffix}@test.com`;
  const uid   = new mongoose.Types.ObjectId();
  const user  = await User.create({
    _id: uid, name: `Dr ${suffix}`, email, role: "doctor", provider_uid: uid.toString(),
  });
  const profile = await DoctorProfile.create({
    user_id: user._id, pmdc_number: `PMDC-${suffix}`, specialty: "General",
    name_as_per_cnic: `Dr ${suffix}`, father_name_as_per_cnic: "Test Father",
    gender: "male", location: { city: "Lahore" }, contact: { phone: "0300-111", email },
    status,
  });
  await DoctorAvailability.create({ doctor_id: profile._id });
  return { user, profile, token: makeToken(user._id) };
}

// Bypasses Mongoose pre-save hook to set last_activity_at to an arbitrary time.
async function setSessionLastActivity(sessionId, date) {
  await Session.collection.updateOne(
    { _id: sessionId },
    { $set: { last_activity_at: date } }
  );
}

// ── Setup / teardown ──────────────────────────────────────────────────────────

// Shared OpenAI mock — every OpenAI instance created by interviewService returns this
let mockCreate;

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
beforeEach(async () => {
  await clearDatabase();
  axios.post.mockReset();
  mockCreate = jest.fn();
  OpenAI.mockImplementation(() => ({ chat: { completions: { create: mockCreate } } }));
  dischargeSvc.getPatientHistory.mockResolvedValue([]);
});

// =============================================================================
// 1. Session creation (POST /api/sessions)
// =============================================================================
describe("POST /api/sessions — create session", () => {
  test("patient creates session → 201, in_progress", async () => {
    const { patient, token } = await buildPatientUser("A");

    const res = await request(app)
      .post("/api/sessions")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("in_progress");
    expect(res.body.patient_id).toBe(patient._id.toString());
  });

  test("doctor cannot create session → 403 (role guard)", async () => {
    const { token } = await buildDoctorUser("verified", "D1");

    const res = await request(app)
      .post("/api/sessions")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  test("admin cannot create session → 403 (role guard)", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const admin   = await User.create({
      _id: adminId, name: "Admin", email: "admin@test.com", role: "admin", provider_uid: adminId.toString(),
    });

    const res = await request(app)
      .post("/api/sessions")
      .set("Authorization", `Bearer ${makeToken(admin._id)}`);

    expect(res.status).toBe(403);
  });

  test("patient user with no patient_id → 400", async () => {
    const bareId = new mongoose.Types.ObjectId();
    const user   = await User.create({
      _id: bareId, name: "Bare Patient", email: "bare@test.com", role: "patient", provider_uid: bareId.toString(),
    });

    const res = await request(app)
      .post("/api/sessions")
      .set("Authorization", `Bearer ${makeToken(user._id)}`);

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No patient profile/);
  });
});

// =============================================================================
// 2. Session reads
// =============================================================================
describe("Session read endpoints", () => {
  test("patient reads own session → 200", async () => {
    const { patient, token } = await buildPatientUser("B");
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .get(`/api/sessions/${session._id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body._id).toBe(session._id.toString());
  });

  test("patient reads another patient's session → 403", async () => {
    const { patient: p1 } = await buildPatientUser("C1");
    const { token: t2 }   = await buildPatientUser("C2");
    const session = await Session.create({ patient_id: p1._id });

    const res = await request(app)
      .get(`/api/sessions/${session._id}`)
      .set("Authorization", `Bearer ${t2}`);

    expect(res.status).toBe(403);
  });

  test("doctor without active assignment reads session → 403", async () => {
    const { patient } = await buildPatientUser("D");
    const { token: docToken } = await buildDoctorUser("verified", "D2");
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .get(`/api/sessions/${session._id}`)
      .set("Authorization", `Bearer ${docToken}`);

    expect(res.status).toBe(403);
  });

  test("soft-deleted session returns 404", async () => {
    const { patient, token } = await buildPatientUser("E");
    const session = await Session.create({ patient_id: patient._id, is_deleted: true });

    const res = await request(app)
      .get(`/api/sessions/${session._id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  test("nonexistent session → 404", async () => {
    const { token } = await buildPatientUser("F");
    const res = await request(app)
      .get(`/api/sessions/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  test("invalid ObjectId format → 400", async () => {
    const { token } = await buildPatientUser("G");
    const res = await request(app)
      .get("/api/sessions/not-an-id")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// 3. Soft delete (PATCH /api/sessions/:id/delete)
// =============================================================================
describe("PATCH /api/sessions/:id/delete — soft delete", () => {
  test("patient soft-deletes own session → 200, is_deleted=true in DB", async () => {
    const { patient, token } = await buildPatientUser("H");
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .patch(`/api/sessions/${session._id}/delete`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);

    const updated = await Session.findById(session._id);
    expect(updated.is_deleted).toBe(true);
  });

  test("soft delete cascades to linked report", async () => {
    const { patient, token } = await buildPatientUser("I");
    const session = await Session.create({ patient_id: patient._id });
    const report  = await Report.create({
      session_id:   session._id,
      patient_id:   patient._id,
      generated_at: new Date(),
    });

    await request(app)
      .patch(`/api/sessions/${session._id}/delete`)
      .set("Authorization", `Bearer ${token}`);

    const updatedReport = await Report.findById(report._id);
    expect(updatedReport.is_deleted).toBe(true);
  });

  test("doctor cannot soft-delete (route-level guard) → 403", async () => {
    const { patient } = await buildPatientUser("J");
    const { profile, token: docToken } = await buildDoctorUser("verified", "J1");
    await PatientDoctorAssignment.create({
      patient_id: patient._id, doctor_id: profile._id, status: "active",
    });
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .patch(`/api/sessions/${session._id}/delete`)
      .set("Authorization", `Bearer ${docToken}`);

    // authorize("patient") at route level — doctor gets 403 regardless of canAccessPatient
    expect(res.status).toBe(403);
  });

  test("already-deleted session → 404", async () => {
    const { patient, token } = await buildPatientUser("K");
    const session = await Session.create({ patient_id: patient._id, is_deleted: true });

    const res = await request(app)
      .patch(`/api/sessions/${session._id}/delete`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});

// =============================================================================
// 4. processTurn guards and happy path
// =============================================================================
describe("POST /api/sessions/:id/turn — processTurn", () => {
  test("wrong patient accessing another patient's session → 403", async () => {
    const { patient: p1 }   = await buildPatientUser("L1");
    const { token: token2 } = await buildPatientUser("L2");
    const session = await Session.create({ patient_id: p1._id });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token2}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Access denied/);
  });

  test("patient_text too long (>2000 chars) → 400", async () => {
    const { patient, token } = await buildPatientUser("M");
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "a".repeat(2001) });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/2000/);
  });

  test("no patient_text → 400", async () => {
    const { patient, token } = await buildPatientUser("N");
    const session = await Session.create({ patient_id: patient._id });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/patient_text/);
  });

  test("completed session → 409", async () => {
    const { patient, token } = await buildPatientUser("O");
    const session = await Session.create({ patient_id: patient._id, status: "completed" });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already ended/);
  });

  test("failed session → 409", async () => {
    const { patient, token } = await buildPatientUser("P");
    const session = await Session.create({ patient_id: patient._id, status: "failed" });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(409);
  });

  test("abandoned session → 409 (status check before activity check)", async () => {
    const { patient, token } = await buildPatientUser("Q");
    const session = await Session.create({ patient_id: patient._id, status: "abandoned" });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/abandoned/);
  });

  test("48-hour inactivity → marks session abandoned, returns 410", async () => {
    const { patient, token } = await buildPatientUser("R");
    const session = await Session.create({ patient_id: patient._id });
    // Bypass pre-save hook to set an old activity time
    const oldTime = new Date(Date.now() - 49 * 60 * 60 * 1000);
    await setSessionLastActivity(session._id, oldTime);

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(410);

    const updated = await Session.findById(session._id);
    expect(updated.status).toBe("abandoned");
  });

  test("happy path in_progress turn — OpenAI returns continue", async () => {
    const { patient, token } = await buildPatientUser("S");
    const session = await Session.create({ patient_id: patient._id });

    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status:               "continue",
        message:              "What other symptoms do you have?",
        correctedPatientText: "I have a headache",
        questionType:         "text",
        options:              [],
        sessionName:          "",
        off_topic:            false,
      }) } }],
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "I have a headache" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("continue");
    expect(res.body.message).toBe("What other symptoms do you have?");

    // Turn saved to session
    const updated = await Session.findById(session._id);
    expect(updated.turn_count).toBe(1);
    expect(updated.transcript).toHaveLength(1);
    expect(updated.transcript[0].patient_corrected).toBe("I have a headache");
  });

  test("completion turn — OpenAI returns complete, report is created", async () => {
    const { patient, token } = await buildPatientUser("T");
    // turn_count:10 so the min-turn guard (requires ≥10) doesn't intercept the AI "complete"
    // and the checkpoint does not re-fire (turn 11 ≠ 10).
    const session = await Session.create({ patient_id: patient._id, turn_count: 10 });

    // First mock: OpenAI interview turn response (status=complete)
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status:               "complete",
        message:              "Thank you — generating your report.",
        correctedPatientText: "I feel better now",
        questionType:         "text",
        options:              [],
        sessionName:          "Headache Session",
        off_topic:            false,
      }) } }],
    });
    // Second mock: the finalize pipeline response (still uses EC2 via axios)
    axios.post.mockResolvedValueOnce({
      data: {
        ragQuery:             "headache symptoms",
        diagnosticQuery:      "headache",
        verifiedEntities:     [],
        rankedDiseases:       [],
        retrievedSources:     [],
        medicationInfo:       {},
        doctorReport:         {},
        patientSummary:       {},
        interpretedDiagnoses: [],
      },
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "I feel better now" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("complete");
    expect(res.body.report_id).toBeDefined();
    // The finalize request carries the specialty list the AI must choose from
    expect(axios.post.mock.calls.at(-1)[1].specialties).toContain("General Physician");
    // and the patient's saved profile history
    expect(axios.post.mock.calls.at(-1)[1]).toEqual(expect.objectContaining({
      profile_medications: expect.any(Array),
      profile_allergies:   expect.any(Array),
      profile_conditions:  expect.any(Array),
    }));
    // prior_discharge_summaries is handled by Express now — must NOT reach EC2
    expect(axios.post.mock.calls.at(-1)[1]).not.toHaveProperty("prior_discharge_summaries");

    // Session marked completed (session_name not set here — turn_count=10 means request_session_name=false)
    const updatedSession = await Session.findById(session._id);
    expect(updatedSession.status).toBe("completed");

    // Report created
    const report = await Report.findById(res.body.report_id);
    expect(report).not.toBeNull();
    expect(report.patient_id.toString()).toBe(patient._id.toString());
  });

  test("OpenAI API error on interview turn → 502", async () => {
    const { patient, token } = await buildPatientUser("U");
    const session = await Session.create({ patient_id: patient._id });

    // runInterviewTurn wraps OpenAI errors with .response so the controller returns 502
    const apiError = new Error("OpenAI API error");
    apiError.status = 500;
    mockCreate.mockRejectedValueOnce(apiError);

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(502);
    expect(res.body.error).toBe("AI service error");
  });
});

// =============================================================================
// Session failure and automatic abandonment
// =============================================================================
describe("Session end states", () => {
  test("finalize pipeline error on the last turn → session marked failed, final turn kept, 502", async () => {
    const { patient, token } = await buildPatientUser("F");
    const session = await Session.create({ patient_id: patient._id, turn_count: 10 });

    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status: "complete", message: "Thank you — generating your report.",
        correctedPatientText: "No allergies", questionType: "text", options: [],
        sessionName: "", off_topic: false,
      }) } }],
    });
    axios.post.mockRejectedValueOnce(Object.assign(new Error("AI down"), { response: { status: 500, data: {} } }));

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "no allergies" });

    expect(res.status).toBe(502);
    expect(res.body.session_status).toBe("failed");
    const saved = await Session.findById(session._id);
    expect(saved.status).toBe("failed");
    expect(saved.transcript).toHaveLength(1);
    expect(saved.completed_at).toBeNull();
    expect(await Report.countDocuments({ session_id: session._id })).toBe(0);
  });

  test("finalize timeout is not retried (would rerun the whole report) → session failed", async () => {
    const { patient, token } = await buildPatientUser("T");
    const session = await Session.create({ patient_id: patient._id, turn_count: 10 });

    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status: "complete", message: "Thank you — generating your report.",
        correctedPatientText: "No allergies", questionType: "text", options: [],
        sessionName: "", off_topic: false,
      }) } }],
    });
    axios.post.mockRejectedValueOnce(Object.assign(new Error("timeout of 180000ms exceeded"), { code: "ECONNABORTED" }));
    const callsBefore = axios.post.mock.calls.length;

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "no allergies" });

    expect(axios.post.mock.calls.length - callsBefore).toBe(1); // only one finalize call, no retry
    expect(axios.post.mock.calls.at(-1)[2].timeout).toBe(180_000);
    expect(res.status).toBe(500);
    expect(res.body.session_status).toBe("failed");
    expect((await Session.findById(session._id)).status).toBe("failed");
  });

  test("abandonInactiveSessions marks only in-progress sessions idle for over 48 hours", async () => {
    const { abandonInactiveSessions } = require("../services/sessionService");
    const { patient } = await buildPatientUser("A");
    const old = new Date(Date.now() - 49 * 36e5);
    const idle      = await Session.create({ patient_id: patient._id });
    const recent    = await Session.create({ patient_id: patient._id });
    const completed = await Session.create({ patient_id: patient._id, status: "completed" });
    await setSessionLastActivity(idle._id, old);
    await setSessionLastActivity(completed._id, old);

    expect(await abandonInactiveSessions()).toBe(1);
    expect((await Session.findById(idle._id)).status).toBe("abandoned");
    expect((await Session.findById(recent._id)).status).toBe("in_progress");
    expect((await Session.findById(completed._id)).status).toBe("completed");
  });
});

describe("Session name from the first turn", () => {
  test("turn 1 injects session-name note; later turns do not", async () => {
    const { patient, token } = await buildPatientUser("N");
    const session = await Session.create({ patient_id: patient._id });

    const oaiReply = (sessionName) => ({
      choices: [{ message: { content: JSON.stringify({
        status: "continue", message: "Where is the pain?", correctedPatientText: "My back hurts.",
        questionType: "text", options: [], sessionName, off_topic: false,
      }) } }],
    });

    mockCreate.mockResolvedValueOnce(oaiReply("Lower Back Pain"));
    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "my back hurts" });

    // Turn 1: session name note should be injected into the messages
    const turn1Messages = mockCreate.mock.calls[0][0].messages;
    expect(turn1Messages.some(m => m.role === "system" && m.content.includes("session name"))).toBe(true);
    expect((await Session.findById(session._id)).session_name).toBe("Lower Back Pain");

    mockCreate.mockResolvedValueOnce(oaiReply(""));
    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "lower back" });

    // Turn 2: session already named — name note should NOT be in messages
    const turn2Messages = mockCreate.mock.calls[1][0].messages;
    expect(turn2Messages.some(m => m.role === "system" && m.content.includes("session name"))).toBe(false);
    expect((await Session.findById(session._id)).session_name).toBe("Lower Back Pain");
  });
});

describe("Voice message URL validation", () => {
  const turnReply = {
    choices: [{ message: { content: JSON.stringify({
      status: "continue", message: "Next?", correctedPatientText: "Back pain.",
      questionType: "text", options: [], sessionName: "", off_topic: false,
    }) } }],
  };

  test("links that aren't this session's own recordings → 400, turn not forwarded", async () => {
    const { patient, token } = await buildPatientUser("V1");
    const session = await Session.create({ patient_id: patient._id });
    const other   = await Session.create({ patient_id: patient._id });
    axios.post.mockClear();

    for (const voice_message_url of [
      "https://evil.example.com/track.mp3",
      `https://curesense-test.s3.ap-southeast-2.amazonaws.com/sessions/${other._id}/voice/abc.m4a?X-Amz-Signature=x`,
      `s3:sessions/${session._id}/voice/../../../doctors/x/cnic/y.jpg`,
    ]) {
      const res = await request(app).post(`/api/sessions/${session._id}/turn`)
        .set("Authorization", `Bearer ${token}`)
        .send({ patient_text: "back pain", voice_message_url });
      expect(res.status).toBe(400);
    }
    expect(axios.post).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("the signed link /transcribe returned is accepted and stored as a reference", async () => {
    const { patient, token } = await buildPatientUser("V2");
    const session = await Session.create({ patient_id: patient._id });
    const key = `sessions/${session._id}/voice/abc.m4a`;
    mockCreate.mockResolvedValueOnce(turnReply);

    const res = await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "back pain", voice_message_url: `https://curesense-test.s3.ap-southeast-2.amazonaws.com/${key}?X-Amz-Signature=x` });

    expect(res.status).toBe(200);
    expect((await Session.findById(session._id)).transcript[0].voice_message_url).toBe(`s3:${key}`);

    const fetched = await request(app).get(`/api/sessions/${session._id}`).set("Authorization", `Bearer ${token}`);
    expect(fetched.body.transcript[0].voice_message_url).toMatch(new RegExp(`^https://curesense-test\\.s3\\..*/${key}\\?`));
  });
});

test("patient_raw stores the text the patient sent, not the AI service's copy", async () => {
  const { patient, token } = await buildPatientUser("R");
  const session = await Session.create({ patient_id: patient._id });
  mockCreate.mockResolvedValueOnce({
    choices: [{ message: { content: JSON.stringify({
      status: "continue", message: "Since when?", correctedPatientText: "My head hurts a lot.",
      questionType: "text", options: [], sessionName: "", off_topic: false,
    }) } }],
  });

  await request(app).post(`/api/sessions/${session._id}/turn`)
    .set("Authorization", `Bearer ${token}`).send({ patient_text: "mera sar bohot dard kar raha hai" });

  const turn = (await Session.findById(session._id)).transcript[0];
  expect(turn.patient_raw).toBe("mera sar bohot dard kar raha hai");
  expect(turn.patient_corrected).toBe("My head hurts a lot.");
});

// =============================================================================
// Adaptive checkpoint — differential diagnosis interview phases
// =============================================================================

// OpenAI-format mock replies for interview turns and checkpoints
const TURN_REPLY = (n) => ({
  choices: [{ message: { content: JSON.stringify({
    status: "continue", message: `Question ${n}`, correctedPatientText: `Answer ${n}`,
    questionType: "text", options: [], sessionName: "", off_topic: false,
  }) } }],
});

const CHECKPOINT_REPLY = {
  choices: [{ message: { content: JSON.stringify({
    diseases: [
      { name: "Migraine",         icdCode: "G43.9", confidence: 0.87 },
      { name: "Tension headache", icdCode: "G44.2", confidence: 0.71 },
    ],
  }) } }],
};

async function advanceSession(sessionId, token, turns) {
  for (let i = 0; i < turns; i++) {
    mockCreate.mockResolvedValueOnce(TURN_REPLY(i + 1));
    await request(app).post(`/api/sessions/${sessionId}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: `Answer ${i + 1}` });
  }
}

// The checkpoint runs after turns 6 and 10 (see processTurn in sessionService.js).
describe("Adaptive checkpoint — interview phases", () => {
  test("checkpoint NOT called on turns 1–5", async () => {
    const { patient, token } = await buildPatientUser("CP1");
    const session = await Session.create({ patient_id: patient._id });

    for (let i = 0; i < 5; i++) {
      mockCreate.mockResolvedValueOnce(TURN_REPLY(i + 1));
      await request(app).post(`/api/sessions/${session._id}/turn`)
        .set("Authorization", `Bearer ${token}`).send({ patient_text: `answer ${i + 1}` });
    }

    // 5 turns → exactly 5 OpenAI calls, none of them a checkpoint
    expect(mockCreate.mock.calls).toHaveLength(5);
    // No checkpoint system prompt should appear in any call's messages
    const hasCheckpoint = mockCreate.mock.calls.some(([{ messages }]) =>
      messages[0]?.content?.includes("clinical diagnostic AI")
    );
    expect(hasCheckpoint).toBe(false);

    const updated = await Session.findById(session._id);
    expect(updated.interview_diseases).toHaveLength(0);
  });

  test("checkpoint called after turn 6, diseases saved to session", async () => {
    const { patient, token } = await buildPatientUser("CP2");
    const session = await Session.create({ patient_id: patient._id });

    // 5 normal turns
    await advanceSession(session._id, token, 5);

    // Turn 6: interview turn call + checkpoint call
    mockCreate.mockResolvedValueOnce(TURN_REPLY(6));
    mockCreate.mockResolvedValueOnce(CHECKPOINT_REPLY);

    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "answer 6" });

    // 5 prior turns + 1 turn call + 1 checkpoint call = 7 total OpenAI calls
    expect(mockCreate.mock.calls).toHaveLength(7);
    // The 7th call (index 6) must be the checkpoint — its first message is CHECKPOINT_PROMPT
    const checkpointMessages = mockCreate.mock.calls[6][0].messages;
    expect(checkpointMessages[0].content).toMatch(/clinical diagnostic AI/);
    // Checkpoint receives the full conversation history (6 turns × 2 messages = 12)
    expect(checkpointMessages.slice(1)).toHaveLength(12);

    const updated = await Session.findById(session._id);
    expect(updated.interview_diseases).toHaveLength(2);
    expect(updated.interview_diseases[0].name).toBe("Migraine");
  });

  test("differential_diseases injected as system prompt after turn-6 checkpoint", async () => {
    const { patient, token } = await buildPatientUser("CP3");
    const diseases = [{ name: "Migraine", icdCode: "G43.9", confidence: 0.87 }];
    const session  = await Session.create({
      patient_id: patient._id,
      turn_count: 6,
      interview_diseases: diseases,
      transcript: Array.from({ length: 6 }, (_, i) => ({
        turn_number: i + 1, patient_raw: `q${i}`, patient_corrected: `q${i}`,
        assistant_message: `a${i}`, question_type: "text", question_options: [],
      })),
    });

    mockCreate.mockResolvedValueOnce(TURN_REPLY(7));

    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "answer 7" });

    // The turn call's messages should contain the differential system prompt
    const turnMessages = mockCreate.mock.calls[0][0].messages;
    const hasDiffPrompt = turnMessages.some(m =>
      m.role === "system" && m.content.includes("Migraine")
    );
    expect(hasDiffPrompt).toBe(true);
  });

  test("checkpoint NOT called on turns 7–9 (only at 6 and 10)", async () => {
    const { patient, token } = await buildPatientUser("CP4");
    const session = await Session.create({
      patient_id: patient._id,
      turn_count: 6,
      interview_diseases: [{ name: "Migraine", icdCode: "G43.9", confidence: 0.87 }],
      transcript: Array.from({ length: 6 }, (_, i) => ({
        turn_number: i + 1, patient_raw: `q${i}`, patient_corrected: `q${i}`,
        assistant_message: `a${i}`, question_type: "text", question_options: [],
      })),
    });

    for (let i = 7; i <= 9; i++) {
      mockCreate.mockResolvedValueOnce(TURN_REPLY(i));
      await request(app).post(`/api/sessions/${session._id}/turn`)
        .set("Authorization", `Bearer ${token}`).send({ patient_text: `answer ${i}` });
    }

    // 3 turn calls, none checkpoints
    expect(mockCreate.mock.calls).toHaveLength(3);
    const hasCheckpoint = mockCreate.mock.calls.some(([{ messages }]) =>
      messages[0]?.content?.includes("clinical diagnostic AI")
    );
    expect(hasCheckpoint).toBe(false);
  });

  test("checkpoint called again after turn 10, diseases updated", async () => {
    const { patient, token } = await buildPatientUser("CP5");
    const session = await Session.create({
      patient_id: patient._id,
      turn_count: 9,
      interview_diseases: [{ name: "Migraine", icdCode: "G43.9", confidence: 0.87 }],
      transcript: Array.from({ length: 9 }, (_, i) => ({
        turn_number: i + 1, patient_raw: `q${i}`, patient_corrected: `q${i}`,
        assistant_message: `a${i}`, question_type: "text", question_options: [],
      })),
    });

    const updatedCheckpointReply = {
      choices: [{ message: { content: JSON.stringify({
        diseases: [
          { name: "Migraine",         icdCode: "G43.9", confidence: 0.92 },
          { name: "Cluster headache", icdCode: "G44.0", confidence: 0.65 },
        ],
      }) } }],
    };

    mockCreate.mockResolvedValueOnce(TURN_REPLY(10));
    mockCreate.mockResolvedValueOnce(updatedCheckpointReply);

    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "answer 10" });

    // Turn call + checkpoint call = 2 OpenAI calls
    expect(mockCreate.mock.calls).toHaveLength(2);
    // Second call is the checkpoint
    expect(mockCreate.mock.calls[1][0].messages[0].content).toMatch(/clinical diagnostic AI/);

    const updated = await Session.findById(session._id);
    expect(updated.interview_diseases).toHaveLength(2);
    expect(updated.interview_diseases[1].name).toBe("Cluster headache");
  });

  test("interview_diseases passed to finalize on completion", async () => {
    const { patient, token } = await buildPatientUser("CP6");
    const diseases = [{ name: "Migraine", icdCode: "G43.9", confidence: 0.87 }];
    const session  = await Session.create({
      patient_id: patient._id,
      interview_diseases: diseases,
      turn_count: 10,
    });

    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status: "complete", message: "Thank you.", correctedPatientText: "Done.",
        questionType: "text", options: [], sessionName: "", off_topic: false,
      }) } }],
    });
    axios.post.mockResolvedValueOnce({
      data: {
        ragQuery: "", diagnosticQuery: "", verifiedEntities: [], rankedDiseases: [],
        retrievedSources: [], medicationInfo: {}, doctorReport: {}, patientSummary: {},
        interpretedDiagnoses: [], ragQueries: [],
      },
    });

    await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "Done." });

    // Finalize still uses axios (EC2) — verify interview_diseases were forwarded
    const finalizeCall = axios.post.mock.calls.find(c => c[0].includes("/pipeline/finalize"));
    expect(finalizeCall[1].interview_diseases).toHaveLength(1);
    expect(finalizeCall[1].interview_diseases[0]).toMatchObject({ name: "Migraine", icdCode: "G43.9", confidence: 0.87 });
  });

  test("checkpoint OpenAI error on turn 6 → turn still completes, checkpoint_error flag set on session", async () => {
    const { patient, token } = await buildPatientUser("CP7");
    const session = await Session.create({ patient_id: patient._id });

    await advanceSession(session._id, token, 5);

    // Turn 6: interview turn succeeds, checkpoint OpenAI call fails
    mockCreate.mockResolvedValueOnce(TURN_REPLY(6));
    const checkpointError = new Error("OpenAI unavailable");
    mockCreate.mockRejectedValueOnce(checkpointError);

    const res = await request(app).post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`).send({ patient_text: "answer 6" });

    // Interview must NOT crash — smooth fallback
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("continue");

    // Error flag must be persisted so it's visible for debugging
    const updated = await Session.findById(session._id);
    expect(updated.checkpoint_error).toMatch(/^turn_6:/);
  });
});

// =============================================================================
// Edge cases introduced by the interview pipeline migration
// =============================================================================
describe("Interview pipeline migration edge cases", () => {
  test("turn_number ≥ 15 returns hard complete without calling OpenAI; still runs finalize", async () => {
    const { patient, token } = await buildPatientUser("MT1");
    // turn_count=14 → turn_number=15 → triggers INTERVIEW_MAX_TURNS cap
    const session = await Session.create({ patient_id: patient._id, turn_count: 14 });

    // OpenAI should NOT be called — set up finalize (axios) only
    axios.post.mockResolvedValueOnce({
      data: {
        ragQuery: "", diagnosticQuery: "", verifiedEntities: [], rankedDiseases: [],
        retrievedSources: [], medicationInfo: {}, doctorReport: {}, patientSummary: {},
        interpretedDiagnoses: [],
      },
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "last message" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("complete");
    expect(res.body.report_id).toBeDefined();
    // runInterviewTurn short-circuits before the OpenAI call
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("OpenAI returns malformed JSON → interview falls back to continue message", async () => {
    const { patient, token } = await buildPatientUser("MJ1");
    const session = await Session.create({ patient_id: patient._id });

    // Model returns non-JSON (e.g. partial output on token cap)
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: "not valid json at all" } }],
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Hello" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("continue");
    expect(res.body.message).toMatch(/trouble processing/i);
    // Turn was still recorded in the transcript
    const updated = await Session.findById(session._id);
    expect(updated.transcript).toHaveLength(1);
  });

  test("min-turn guard in processTurn blocks premature complete even if runInterviewTurn somehow returns it", async () => {
    const { patient, token } = await buildPatientUser("MG1");
    // Only 3 turns so far — far below the minimum of 10
    const session = await Session.create({ patient_id: patient._id, turn_count: 3 });

    // runInterviewTurn already enforces this, but processTurn has a belt-and-suspenders guard
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status: "complete", message: "Done early.",
        correctedPatientText: "text", questionType: "text", options: [],
        sessionName: "", off_topic: false,
      }) } }],
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "text" });

    expect(res.status).toBe(200);
    // Guard must have overridden "complete" → "continue"
    expect(res.body.status).toBe("continue");
    // Session must NOT be completed or have a report
    const updated = await Session.findById(session._id);
    expect(updated.status).toBe("in_progress");
  });

  test("patient history runs concurrently with finalize; result stored in Report, NOT forwarded to EC2", async () => {
    const { patient, token } = await buildPatientUser("PH1");
    const session = await Session.create({ patient_id: patient._id, turn_count: 10 });

    // Simulate a patient with one prior discharge summary
    dischargeSvc.getPatientHistory.mockResolvedValueOnce([
      { summary: "Previous visit: hypertension managed with lisinopril." },
    ]);

    // OpenAI call 1: interview turn → complete
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        status: "complete", message: "Thank you.",
        correctedPatientText: "Done.", questionType: "text", options: [],
        sessionName: "", off_topic: false,
      }) } }],
    });
    // OpenAI call 2: patient history summary (runs concurrently with EC2 finalize)
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({
        summary: "Patient has a history of hypertension.",
      }) } }],
    });
    // axios: EC2 finalize pipeline
    axios.post.mockResolvedValueOnce({
      data: {
        ragQuery: "", diagnosticQuery: "", verifiedEntities: [], rankedDiseases: [],
        retrievedSources: [], medicationInfo: {}, doctorReport: {}, patientSummary: {},
        interpretedDiagnoses: [],
      },
    });

    const res = await request(app)
      .post(`/api/sessions/${session._id}/turn`)
      .set("Authorization", `Bearer ${token}`)
      .send({ patient_text: "Done." });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("complete");
    expect(res.body.report_id).toBeDefined();

    // EC2 finalize must NOT receive prior_discharge_summaries — Express handles it now
    const finalizePayload = axios.post.mock.calls.find(c => c[0].includes("/pipeline/finalize"))[1];
    expect(finalizePayload).not.toHaveProperty("prior_discharge_summaries");

    // OpenAI was called exactly twice: interview turn + patient history
    expect(mockCreate).toHaveBeenCalledTimes(2);
    // The second call carries the patient history prompt
    const historyMessages = mockCreate.mock.calls[1][0].messages;
    expect(historyMessages[0].content).toMatch(/discharge summaries/i);

    // Report stores the Express-generated patient history summary
    const report = await Report.findById(res.body.report_id);
    expect(report.patient_history_summary).toBe("Patient has a history of hypertension.");
  });
});
