// =============================================================================
// Backend/scripts/e2e-system-server.js — the REAL backend for the full-system
// browser tests (web/e2e-system). Not for production.
//
// 1. Starts an in-memory MongoDB (no Atlas, no Docker).
// 2. Seeds a small world: an admin, a verified doctor, a patient with a finished
//    AI interview + report, and their appointment waiting for admin review.
// 3. Starts the real server (REST + Socket.io) on PORT (default 5055).
//
// The seeded ids are written to E2E_SEED_FILE so the tests can find them.
// Email links are only logged (no SMTP); nothing touches S3 or the AI service.
// =============================================================================
const fs       = require("fs");
const path     = require("path");
const crypto   = require("crypto");
const bcrypt   = require("bcryptjs");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const PASSWORD = "E2e@Pass123";

async function seed() {
  const User                    = require("../models/User");
  const Patient                 = require("../models/Patient");
  const DoctorProfile           = require("../models/DoctorProfile");
  const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
  const Session                 = require("../models/Session");
  const Report                  = require("../models/Report");
  const Appointment             = require("../models/Appointment");

  const password_hash = await bcrypt.hash(PASSWORD, 10);
  const base = { password_hash, email_verified: true };

  const admin = await User.create({ ...base, name: "E2E Admin", email: "admin@e2e.test", role: "admin" });

  const doctorUser = await User.create({ ...base, name: "Dr Sara Ahmed", email: "doctor@e2e.test", role: "doctor" });
  const doctor = await DoctorProfile.create({
    user_id: doctorUser._id, pmdc_number: "PMDC-E2E-1", name_as_per_cnic: "Sara Ahmed", father_name_as_per_cnic: "Ahmed Khan",
    specialty: "Cardiologist", gender: "female", hospital_clinic: "PIMS", location: { city: "Islamabad" },
    contact: { phone: "0300-0000000", email: "doctor@e2e.test" }, status: "verified", consultation_fee: 0,
  });

  const patient = await Patient.create({ name: "Jane Patient", dob: "1992-04-12", gender: "female", contact: { email: "patient@e2e.test" } });
  const patientUser = await User.create({ ...base, name: "Jane Patient", email: "patient@e2e.test", role: "patient", patient_id: patient._id });

  const session = await Session.create({
    patient_id: patient._id, status: "completed", turn_count: 3, session_name: "Chest pain",
    transcript: [
      { turn_number: 1, patient_raw: "Crushing chest pain", patient_corrected: "Crushing chest pain", assistant_message: "When did it start?", question_type: "text", question_options: [] },
      { turn_number: 2, patient_raw: "40 minutes ago", patient_corrected: "40 minutes ago", assistant_message: "Does it spread?", question_type: "text", question_options: [] },
      { turn_number: 3, patient_raw: "To my left arm", patient_corrected: "To my left arm", assistant_message: "Thank you.", question_type: "text", question_options: [] },
    ],
  });
  const report = await Report.create({
    session_id: session._id, patient_id: patient._id,
    emergency_warning: { triggered: true, reason: "Crushing chest pain radiating to the arm", message: "Call 1122 now." },
    interpreted_diagnoses: [
      { disease: "Acute myocardial infarction", icdCode: "I21.9", plausibility: "likely", clinicalReason: "Exertional crushing pain with radiation", patientNote: "A possible heart attack." },
    ],
    doctor_report: { patientComplaintSummary: "Crushing central chest pain for 40 minutes.", ragSummary: "Findings consistent with acute coronary syndrome." },
    patient_summary: { patientComplaintSummary: "You told us about chest pain.", referralSpecialty: "Cardiologist" },
  });

  const assignment = await PatientDoctorAssignment.create({ patient_id: patient._id, doctor_id: doctor._id, status: "pending" });
  const appointment = await Appointment.create({
    patient_id: patient._id, doctor_id: doctor._id, assignment_id: assignment._id, report_id: report._id,
    requested_slot: { date: "2099-01-05", start_time: "09:00", end_time: "09:30" },
    status: "pending_admin_review",
    payment: { required: false, amount: 0, status: "not_required", method: null },
  });

  return {
    password: PASSWORD,
    admin: { email: admin.email },
    doctor: { email: doctorUser.email, profileId: String(doctor._id) },
    patient: { email: patientUser.email, patientId: String(patient._id) },
    reportId: String(report._id),
    appointmentId: String(appointment._id),
  };
}

(async () => {
  // A port below the ephemeral range, so nothing else is handed the same number
  const mongod = await MongoMemoryServer.create({ instance: { port: 20000 + Math.floor(Math.random() * 10000), ip: "127.0.0.1" } });
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB  = "cs_system_test";
  process.env.PORT        = process.env.PORT || "5055";
  // LOAD_TEST=1: switch off the per-IP rate limits (they are skipped when NODE_ENV=test)
  // so a load test from ONE machine measures capacity, not the limiter. This server
  // is disposable (in-memory database); never do this on a real deployment.
  process.env.NODE_ENV    = process.env.LOAD_TEST === "1" ? "test" : "development";
  process.env.JWT_SECRET  = process.env.JWT_SECRET || crypto.randomBytes(48).toString("hex");
  process.env.FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5174";
  process.env.PUBLIC_API_URL = `http://localhost:${process.env.PORT}`;

  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB });
  const ids = await seed();
  await mongoose.disconnect();

  const out = process.env.E2E_SEED_FILE || path.join(__dirname, "..", ".e2e-seed.json");
  fs.writeFileSync(out, JSON.stringify(ids, null, 2));
  console.log(`[e2e] seeded → ${out}`);

  const stop = async () => { await mongod.stop().catch(() => {}); };
  process.once("exit", stop);

  require("../server.js"); // the real backend
})().catch((err) => {
  console.error("[e2e] failed to start:", err);
  process.exit(1);
});
