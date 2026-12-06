// =============================================================================
// Backend/tests/reportHistory.test.js — patient Health Reports filters
// GET /api/sessions/patient/:patientId/history
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User                    = require("../models/User");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");
const Report                  = require("../models/Report");
const Session                 = require("../models/Session");
const ImageUpload             = require("../models/ImageUpload");
const { patientHistory, _internal } = require("../services/reportHistoryService");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => await clearDatabase());

const auth = (id) => `Bearer ${jwt.sign({ sub: String(id), tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;

// "Today" for every test is Wed 2026-11-25 (Pakistan time).
const TODAY = "2026-11-25";
// Karachi is UTC+5: local 2026-11-25 09:00 = 04:00Z
const pk = (date, hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h - 5, m));
};

let seq = 0;
async function makePatient(name = "Sara") {
  seq += 1;
  const patient = await Patient.create({ name, contact: { email: `h${seq}@t.com` } });
  const _id = new mongoose.Types.ObjectId();
  const user = await User.create({ _id, name, email: `h${seq}@t.com`, role: "patient", patient_id: patient._id, provider_uid: _id.toString() });
  return { patient, user };
}

async function makeDoctor(name, specialty) {
  seq += 1;
  const _id = new mongoose.Types.ObjectId();
  await User.create({ _id, name, email: `hd${seq}@t.com`, role: "doctor", provider_uid: _id.toString() });
  return DoctorProfile.create({
    user_id: _id, pmdc_number: `RH-${seq}`, name_as_per_cnic: name, father_name_as_per_cnic: "F", specialty,
    gender: "male", location: { city: "Lahore" }, contact: { phone: "0", email: `hd${seq}@t.com` }, status: "verified",
  });
}

// A consultation (+ optional report / appointment / scan)
async function consult(patient, {
  name = "Consultation", status = "completed", start, end = null, voice = false,
  bodyParts = [], symptoms = [], conditions = [], referral = "", emergency = false,
  appointment = null, doctor = null, scan = false, deleted = false,
}) {
  const session = await Session.create({
    patient_id: patient._id, status, session_name: name, started_at: start, last_activity_at: end || start,
    completed_at: status === "completed" ? end || start : null, is_deleted: deleted,
    transcript: [{ turn_number: 1, patient_raw: "x", patient_corrected: "x", assistant_message: "q", voice_message_url: voice ? "https://cdn/voice.m4a" : null }],
    turn_count: 1,
  });
  // the model's pre-save hook stamps last_activity_at = now; restore the fixture time
  await Session.updateOne({ _id: session._id }, { $set: { last_activity_at: end || start } });
  if (status !== "completed") return session;

  const report = await Report.create({
    session_id: session._id, patient_id: patient._id, generated_at: end || start, is_deleted: deleted,
    entities: [
      ...bodyParts.map((k) => ({ category: "body part", keyword: k })),
      ...symptoms.map((k) => ({ category: "symptom", keyword: k })),
    ],
    interpreted_diagnoses: conditions.map(([disease, plausibility]) => ({ disease, plausibility })),
    patient_summary: { referralSpecialty: referral },
    emergency_warning: { triggered: emergency },
  });
  if (appointment) {
    const a = await PatientDoctorAssignment.findOneAndUpdate(
      { patient_id: patient._id, doctor_id: doctor._id }, { $setOnInsert: { status: "active" } }, { upsert: true, new: true });
    const appt = await Appointment.create({
      patient_id: patient._id, doctor_id: doctor._id, assignment_id: a._id, report_id: report._id,
      requested_slot: { date: TODAY, start_time: "10:00", end_time: "10:30" }, status: appointment,
    });
    // cancelled/rejected bookings unlink the report, like the real flow
    if (["pending_admin_review", "confirmed", "completed"].includes(appointment)) {
      await Report.updateOne({ _id: report._id }, { appointment_id: appt._id });
    }
  }
  if (scan) {
    await ImageUpload.create({
      patient_id: patient._id, report_id: report._id, upload_type: "xray", source: "post_session",
      storage_url: "https://cdn/x.png", original_filename: "x.png", mime_type: "image/png", status: "complete",
    }).catch(() => ImageUpload.collection.insertOne({ patient_id: patient._id, report_id: report._id, source: "post_session", deleted_at: null }));
  }
  return session;
}

async function seed() {
  const { patient, user } = await makePatient();
  const ortho = await makeDoctor("Dr. Bone", "Orthopedic Surgeon");
  const cardio = await makeDoctor("Dr. Heart", "Cardiology");

  await consult(patient, { name: "Back Pain", start: pk("2026-11-25", "09:00"), end: pk("2026-11-25", "09:20"),
    bodyParts: ["back"], symptoms: ["Sharp or stabbing"], conditions: [["Lumbar strain", "likely"], ["Kidney stone", "unlikely"]],
    referral: "Orthopedic Surgeon", appointment: "confirmed", doctor: ortho });
  await consult(patient, { name: "Chest Tightness", start: pk("2026-11-24", "22:30"), end: pk("2026-11-25", "00:10"), voice: true,
    bodyParts: ["chest"], symptoms: ["tightness"], conditions: [["Stable angina", "possible"]],
    referral: "Cardiologist", emergency: true, appointment: "completed", doctor: cardio, scan: true });
  await consult(patient, { name: "Sore Throat", start: pk("2026-11-18", "14:00"), end: pk("2026-11-18", "14:15"),
    symptoms: ["fever"], conditions: [["Pharyngitis", "likely"]], referral: "", appointment: "cancelled", doctor: ortho });
  await consult(patient, { name: "Headache", start: pk("2026-10-31", "18:30"), end: pk("2026-10-31", "18:45"), referral: "Neurologist" });
  await consult(patient, { name: "Ongoing chat", status: "in_progress", start: pk("2026-11-25", "05:30") });
  await consult(patient, { name: "Old abandoned", status: "abandoned", start: pk("2026-11-01", "11:00") });
  await consult(patient, { name: "Broken", status: "failed", start: pk("2026-11-20", "19:00") });
  await consult(patient, { name: "Deleted one", start: pk("2026-11-25", "10:00"), deleted: true });
  return { patient, user };
}

const names = (r) => r.results.map((x) => x.session_name);
const run = (ctx, q) => patientHistory(ctx.patient._id, ctx.user, q, { today: TODAY });

describe("time & date helpers (Asia/Karachi)", () => {
  const { dateWindow, inTimeWindow, timeWindow, localParts } = _internal;
  test("local parts use Pakistan time", () => {
    expect(localParts(new Date("2026-11-24T19:30:00Z"))).toEqual({ date: "2026-11-25", minutes: 30 }); // 00:30 next day
  });
  test("date presets", () => {
    expect(dateWindow("today", null, null, TODAY)).toEqual([TODAY, TODAY]);
    expect(dateWindow("yesterday", null, null, TODAY)).toEqual(["2026-11-24", "2026-11-24"]);
    expect(dateWindow("last_7_days", null, null, TODAY)).toEqual(["2026-11-19", TODAY]);
    expect(dateWindow("this_week", null, null, TODAY)).toEqual(["2026-11-23", TODAY]); // Monday
    expect(dateWindow("this_month", null, null, TODAY)).toEqual(["2026-11-01", TODAY]);
    expect(dateWindow("previous_month", null, null, TODAY)).toEqual(["2026-10-01", "2026-10-31"]);
    expect(dateWindow("previous_month", null, null, "2026-01-10")).toEqual(["2025-12-01", "2025-12-31"]);
  });
  test("night slot wraps midnight", () => {
    const night = timeWindow("night");
    expect(inTimeWindow(23 * 60, night)).toBe(true);
    expect(inTimeWindow(2 * 60, night)).toBe(true);
    expect(inTimeWindow(6 * 60, night)).toBe(false);
    expect(inTimeWindow(12 * 60, timeWindow("morning"))).toBe(false); // 12:00 is afternoon
  });
});

describe("patient history filters", () => {
  test("default: all non-deleted consultations, newest first, with tab counts", async () => {
    const ctx = await seed();
    const r = await run(ctx, {});
    expect(r.total).toBe(7);
    expect(names(r)[0]).toBe("Back Pain");
    expect(names(r)).not.toContain("Deleted one");
    expect(r.counts).toEqual({ all: 7, in_progress: 1, completed: 4, ended: 2, awaiting_doctor: 1, expired: 1, failed: 1 });
  });

  test("status tabs", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { status: "in_progress" }))).toEqual(["Ongoing chat"]);
    expect(names(await run(ctx, { status: "expired" }))).toEqual(["Old abandoned"]);
    expect(names(await run(ctx, { status: "failed" }))).toEqual(["Broken"]);
    expect(names(await run(ctx, { status: "awaiting_doctor" }))).toEqual(["Back Pain"]);
    expect(names(await run(ctx, { status: "ended" })).sort()).toEqual(["Broken", "Old abandoned"]);
  });

  test("date: started today vs completed today (a consultation that crossed midnight)", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { range: "today" })).sort()).toEqual(["Back Pain", "Ongoing chat"]);
    expect(names(await run(ctx, { range: "today", date_field: "completed" })).sort()).toEqual(["Back Pain", "Chest Tightness"]);
    expect(names(await run(ctx, { range: "yesterday" }))).toEqual(["Chest Tightness"]);
  });

  test("previous month and custom range boundaries are inclusive", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { range: "previous_month" }))).toEqual(["Headache"]);
    expect(names(await run(ctx, { range: "custom", from: "2026-11-18", to: "2026-11-18" }))).toEqual(["Sore Throat"]);
    expect((await run(ctx, { range: "custom", from: "2026-11-19" })).total).toBe(4);
  });

  test("time of day uses the consultation start time", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { time_slot: "morning" })).sort()).toEqual(["Back Pain", "Old abandoned"]);
    expect(names(await run(ctx, { time_slot: "night" })).sort()).toEqual(["Chest Tightness", "Ongoing chat"]);
    expect(names(await run(ctx, { time_slot: "custom", time_from: "13:00", time_to: "15:00" }))).toEqual(["Sore Throat"]);
  });

  test("combined filters: Completed + Last 7 Days + Morning", async () => {
    const ctx = await seed();
    const r = await run(ctx, { status: "completed", range: "last_7_days", time_slot: "morning" });
    expect(names(r)).toEqual(["Back Pain"]);
    // tab counts reflect the other filters
    expect(r.counts.completed).toBe(1);
    expect(r.counts.in_progress).toBe(0);
  });

  test("medical filters (case-insensitive); unlikely diagnoses are never matched or exposed", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { body_part: "BACK" }))).toEqual(["Back Pain"]);
    expect(names(await run(ctx, { symptom: "tightness" }))).toEqual(["Chest Tightness"]);
    expect(names(await run(ctx, { condition: "pharyngitis" }))).toEqual(["Sore Throat"]);
    expect((await run(ctx, { condition: "Kidney stone" })).total).toBe(0);
    expect(names(await run(ctx, { specialty: "cardiologist" }))).toEqual(["Chest Tightness"]);
    const r = await run(ctx, {});
    expect(JSON.stringify(r)).not.toContain("Kidney stone");
  });

  test("consultation type", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { consult_type: "combined" }))).toEqual(["Chest Tightness"]);
    expect((await run(ctx, { consult_type: "voice" })).total).toBe(0);
    expect((await run(ctx, { consult_type: "text" })).total).toBe(6);
  });

  test("referral and appointment filters, including cancelled bookings that unlinked the report", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { referral: "not_referred" }))).toEqual(["Sore Throat"]);
    expect((await run(ctx, { referral: "referred" })).total).toBe(3);
    expect(names(await run(ctx, { appointment: "with_doctor" }))).toEqual(["Back Pain"]);
    expect(names(await run(ctx, { appointment: "completed" }))).toEqual(["Chest Tightness"]);
    expect(names(await run(ctx, { appointment: "cancelled" }))).toEqual(["Sore Throat"]);
    expect(names(await run(ctx, { doctor_specialty: "cardiology" }))).toEqual(["Chest Tightness"]);
    // patient-facing: "Appointment booked" = upcoming or done; "No appointment" includes cancelled bookings
    expect(names(await run(ctx, { appointment: "has" })).sort()).toEqual(["Back Pain", "Chest Tightness"]);
    expect(names(await run(ctx, { appointment: "not_booked" })).sort()).toEqual(["Broken", "Headache", "Old abandoned", "Ongoing chat", "Sore Throat"]);
  });

  test("search across title, symptoms, body part, condition and doctor name", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { q: "throat" }))).toEqual(["Sore Throat"]);
    expect(names(await run(ctx, { q: "stabbing" }))).toEqual(["Back Pain"]);
    expect(names(await run(ctx, { q: "angina" }))).toEqual(["Chest Tightness"]);
    expect(names(await run(ctx, { q: "dr. heart" }))).toEqual(["Chest Tightness"]);
    expect((await run(ctx, { q: "nothing-matches" })).total).toBe(0);
  });

  test("sorting", async () => {
    const ctx = await seed();
    expect(names(await run(ctx, { sort: "oldest" }))[0]).toBe("Headache");
    expect(names(await run(ctx, { sort: "recently_completed", status: "completed" }))).toEqual(["Back Pain", "Chest Tightness", "Sore Throat", "Headache"]);
    expect(names(await run(ctx, { sort: "recently_updated" }))[0]).toBe("Back Pain");
  });

  test("pagination", async () => {
    const ctx = await seed();
    const p1 = await run(ctx, { limit: 3, page: 1 });
    const p3 = await run(ctx, { limit: 3, page: 3 });
    expect(p1.results).toHaveLength(3);
    expect(p3.results).toHaveLength(1);
    expect(p1.total).toBe(7);
  });

  test("filter options come from the patient's own data", async () => {
    const ctx = await seed();
    const { options } = await run(ctx, {});
    expect(options.body_parts).toBeUndefined();   // keyword lists are no longer sent to patients
    expect(options.symptoms).toBeUndefined();
    expect(options.conditions).toEqual(["Lumbar strain", "Pharyngitis", "Stable angina"]);
    expect(options.specialties).toEqual(["Cardiologist", "Neurologist", "Orthopedic Surgeon"]);
    expect(options.doctor_specialties).toEqual(["Cardiology", "Orthopedic Surgeon"]);
    expect(options.consultation_types).toEqual(["text", "combined"]);
  });

  test("invalid input → 400", async () => {
    const ctx = await seed();
    for (const q of [{ status: "cancelled" }, { range: "forever" }, { range: "custom", from: "2026-11-20", to: "2026-11-01" },
      { time_slot: "custom", time_from: "25:00", time_to: "10:00" }, { sort: "random" }, { consult_type: "video" }]) {
      await expect(run(ctx, q)).rejects.toMatchObject({ statusCode: 400 });
    }
  });
});

describe("API & privacy", () => {
  test("patient gets their own history; patient-safe fields only", async () => {
    const ctx = await seed();
    const res = await request(app).get(`/api/sessions/patient/${ctx.patient._id}/history?status=completed&range=custom&from=2026-11-19&to=2026-11-25&time_slot=morning`)
      .set("Authorization", auth(ctx.user._id));
    expect(res.status).toBe(200);
    expect(res.body.results.map((x) => x.session_name)).toEqual(["Back Pain"]);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/"entities"|"transcript"|doctor_report|disease_ranking/);
  });

  test("another patient's history → 403; doctors use their own views", async () => {
    const ctx = await seed();
    const other = await makePatient("Other");
    const res = await request(app).get(`/api/sessions/patient/${ctx.patient._id}/history`).set("Authorization", auth(other.user._id));
    expect(res.status).toBe(403);
  });

  test("a consultation that was started but never answered isn't listed or counted", async () => {
    const { patient, user } = await makePatient("Empty");
    await Session.create({ patient_id: patient._id, status: "in_progress", turn_count: 0 });
    await Session.create({ patient_id: patient._id, status: "abandoned", turn_count: 0 });
    const answered = await Session.create({
      patient_id: patient._id, status: "in_progress", turn_count: 1,
      transcript: [{ turn_number: 1, patient_raw: "x", patient_corrected: "x", assistant_message: "q" }],
    });
    const res = await request(app).get(`/api/sessions/patient/${patient._id}/history`).set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect(res.body.total_all).toBe(1);
    expect(res.body.results.map((r) => String(r.session_id || r._id))).toEqual([String(answered._id)]);
    expect(res.body.counts).toMatchObject({ all: 1, in_progress: 1, expired: 0 });
  });

  test("a patient with no consultations gets an empty, well-formed response", async () => {
    const { patient, user } = await makePatient("New");
    const res = await request(app).get(`/api/sessions/patient/${patient._id}/history`).set("Authorization", auth(user._id));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, total_all: 0, results: [] });
  });
});
