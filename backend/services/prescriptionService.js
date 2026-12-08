// =============================================================================
// Backend/services/prescriptionService.js — issuing and reading prescriptions
//
// Only the appointment's own doctor issues; the patient, that doctor and admins
// can read. Re-issuing creates a new version and supersedes the old one.
// =============================================================================
const { AppError }    = require("../utils/errors");
const logger          = require("../utils/logger");
const Prescription    = require("../models/Prescription");
const Appointment     = require("../models/Appointment");
const DoctorProfile   = require("../models/DoctorProfile");
const Patient         = require("../models/Patient");
const User            = require("../models/User");
const notify          = require("./notifyService");
const { sendPushNotification } = require("./notificationService");
const { ageFrom }     = require("./reportPdf/layout");

const MAX_ITEMS = 20;
const MAX_TESTS = 20;
const TIMINGS = new Set(["", "after_meal", "before_meal", "with_meal", "empty_stomach", "bedtime", "as_needed"]);
const ISSUABLE_STATUSES = new Set(["confirmed", "completed"]);

// ── Validation ────────────────────────────────────────────────────────────────

function text(value, field, max, { required = false } = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new AppError(`${field} must be text`, 400);
  const clean = value.trim();
  if (required && !clean) throw new AppError(`${field} is required`, 400);
  if (clean.length > max) throw new AppError(`${field} must be at most ${max} characters`, 400);
  return clean;
}

function cleanInput(body = {}) {
  // Doctor confirmed no medication is needed for this case.
  if (body.no_prescription === true) {
    return {
      no_prescription: true,
      diagnosis: text(body.diagnosis || "", "Diagnosis", 300),
      items:     [],
      advice:    text(body.advice || "", "Advice", 2000),
      tests:     [],
      follow_up_date: null,
    };
  }

  if (!Array.isArray(body.items) || !body.items.length)
    throw new AppError("Add at least one medicine", 400);
  if (body.items.length > MAX_ITEMS)
    throw new AppError(`A prescription can have at most ${MAX_ITEMS} medicines`, 400);

  const items = body.items.map((item, i) => {
    if (!item || typeof item !== "object") throw new AppError(`Medicine ${i + 1} is invalid`, 400);
    const timing = item.timing ?? "";
    if (!TIMINGS.has(timing)) throw new AppError(`Medicine ${i + 1}: invalid timing`, 400);
    return {
      medicine:     text(item.medicine,     `Medicine ${i + 1} name`, 100, { required: true }),
      strength:     text(item.strength,     `Medicine ${i + 1} strength`, 40),
      form:         text(item.form,         `Medicine ${i + 1} form`, 30),
      dose:         text(item.dose,         `Medicine ${i + 1} dose`, 30),
      timing,
      duration:     text(item.duration,     `Medicine ${i + 1} duration`, 30),
      instructions: text(item.instructions, `Medicine ${i + 1} instructions`, 200),
    };
  });

  const tests = body.tests ?? [];
  if (!Array.isArray(tests) || tests.length > MAX_TESTS) throw new AppError(`tests must be a list of at most ${MAX_TESTS}`, 400);

  let follow_up_date = null;
  if (body.follow_up_date) {
    const d = new Date(body.follow_up_date);
    if (typeof body.follow_up_date !== "string" || Number.isNaN(d.getTime())) throw new AppError("follow_up_date is not a valid date", 400);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    if (d < today) throw new AppError("follow_up_date can't be in the past", 400);
    follow_up_date = d;
  }

  return {
    diagnosis: text(body.diagnosis, "Diagnosis", 300),
    items,
    advice:    text(body.advice, "Advice", 2000),
    tests:     tests.map((t, i) => text(t, `Test ${i + 1}`, 100)).filter(Boolean),
    follow_up_date,
  };
}

// ── Access ────────────────────────────────────────────────────────────────────

// The user's role on this appointment ("patient" | "doctor" | "admin"), or null if they have none.
async function accessFor(appointment, user) {
  if (user.role === "admin") return "admin";
  if (user.role === "patient" && String(appointment.patient_id) === String(user.patient_id)) return "patient";
  if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id").lean();
    if (profile && String(appointment.doctor_id) === String(profile._id)) return "doctor";
  }
  return null;
}

async function loadAppointment(appointmentId) {
  const appointment = await Appointment.findById(appointmentId).select("patient_id doctor_id status requested_slot").lean();
  if (!appointment) throw new AppError("Appointment not found", 404);
  return appointment;
}

// A prescription document (any version) the user may read.
async function loadAccessiblePrescription(id, user) {
  const rx = await Prescription.findById(id);
  if (!rx) throw new AppError("Prescription not found", 404);
  const appointment = await loadAppointment(rx.appointment_id);
  if (!(await accessFor(appointment, user))) throw new AppError("Prescription not found", 404);
  return rx;
}

// ── Issue ─────────────────────────────────────────────────────────────────────

function rxNumberFor(appointment) {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `RX-${ymd}-${String(appointment._id).slice(-6).toUpperCase()}`;
}

// "blue area, islamabad" + "Islamabad" → no repeated city
function joinAddress(address, city) {
  const a = String(address || "").trim();
  const c = String(city || "").trim();
  if (!c || a.toLowerCase().includes(c.toLowerCase())) return a;
  return [a, c].filter(Boolean).join(", ");
}

// "moiza imran" → "Moiza Imran" (names typed in lowercase); other capitals are kept
function properName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").replace(/(^|\s)(\p{Ll})/gu, (m, sp, ch) => sp + ch.toUpperCase());
}

async function snapshotFor(appointment) {
  const [profile, patient] = await Promise.all([
    DoctorProfile.findById(appointment.doctor_id)
      .select("user_id specialty sub_specialty pmdc_number hospital_clinic location contact education")
      .populate("user_id", "name").lean(),
    Patient.findById(appointment.patient_id).select("name dob gender").lean(),
  ]);
  const name = profile?.user_id?.name || "";
  return {
    doctor: {
      name:        /^dr\.?\s/i.test(name) ? properName(name) : `Dr. ${properName(name)}`,
      degrees:     (profile?.education || []).map((e) => e.degree).filter(Boolean).join(", "),
      specialty:   [profile?.specialty, profile?.sub_specialty].filter(Boolean).join(" · "),
      pmdc_number: profile?.pmdc_number || "",
      clinic:      profile?.hospital_clinic || "",
      address:     joinAddress(profile?.location?.address, profile?.location?.city),
      phone:       profile?.contact?.phone || "",
    },
    patient: {
      name:   properName(patient?.name),
      age:    ageFrom(patient?.dob),
      gender: patient?.gender || "",
    },
  };
}

async function issuePrescription(appointmentId, body, user) {
  const appointment = await loadAppointment(appointmentId);
  if ((await accessFor(appointment, user)) !== "doctor")
    throw new AppError("Only the doctor handling this appointment can write its prescription", 403);
  if (!ISSUABLE_STATUSES.has(appointment.status))
    throw new AppError("A prescription can only be written for a confirmed or completed appointment", 409);

  const input = cleanInput(body);
  const current = await Prescription.findOne({ appointment_id: appointment._id, status: "active" });

  // Free the "one active per appointment" slot first; restore it if the new version can't be saved
  if (current) await Prescription.updateOne({ _id: current._id }, { $set: { status: "superseded" } });
  let rx;
  try {
    rx = await Prescription.create({
      ...input,
      appointment_id: appointment._id,
      patient_id:     appointment.patient_id,
      doctor_id:      appointment.doctor_id,
      issued_by:      user._id,
      rx_number:      current?.rx_number || rxNumberFor(appointment),
      version:        (current?.version || 0) + 1,
      issued_at:      new Date(),
      snapshot:       await snapshotFor(appointment),
    });
  } catch (err) {
    if (current) await Prescription.updateOne({ _id: current._id }, { $set: { status: "active" } }).catch(() => {});
    if (err.code === 11000) throw new AppError("This prescription was just updated — please refresh and try again", 409);
    throw err;
  }

  if (!rx.no_prescription) notifyPatient(appointment, rx);
  return rx;
}

// Push + email to the patient; never fails the request
function notifyPatient(appointment, rx) {
  notify.fireAndForget(async () => {
    const doctor = rx.snapshot?.doctor?.name || "Your doctor";
    const updated = rx.version > 1;
    const patientUser = await User.findOne({ patient_id: appointment.patient_id }).select("expo_push_token").lean();
    if (patientUser?.expo_push_token) {
      await sendPushNotification(patientUser.expo_push_token, {
        title: updated ? "Prescription updated" : "New prescription",
        body:  `${doctor} has ${updated ? "updated your" : "issued a"} prescription. Open the appointment to view or download it.`,
        data:  { type: "prescription", appointment_id: String(appointment._id) },
      });
    }
    await notify.emailPatient(appointment.patient_id, "appointment_updates", {
      subject: updated ? "Your prescription was updated" : "You have a new prescription",
      heading: updated ? "Prescription updated" : "New prescription",
      lines: [
        `${doctor} has ${updated ? "updated your" : "issued a"} prescription (${rx.rx_number}${updated ? `, version ${rx.version}` : ""}).`,
        "Open the appointment in the CureSense app to view it or download it as a PDF.",
      ],
    });
  }, { appointment_id: String(appointment._id), event: "prescription_issued" });
}

// ── Read ──────────────────────────────────────────────────────────────────────

// The active prescription for an appointment plus a list of earlier versions.
async function getForAppointment(appointmentId, user) {
  const appointment = await loadAppointment(appointmentId);
  if (!(await accessFor(appointment, user))) throw new AppError("Appointment not found", 404);

  const all = await Prescription.find({ appointment_id: appointment._id }).sort({ version: -1 }).lean();
  return {
    prescription: all.find((p) => p.status === "active") || null,
    versions: all.map(({ _id, version, status, issued_at }) => ({ _id, version, status, issued_at })),
  };
}

module.exports = { issuePrescription, getForAppointment, loadAccessiblePrescription, cleanInput, properName, joinAddress };
