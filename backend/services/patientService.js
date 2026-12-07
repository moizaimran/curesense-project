const { AppError }          = require("../utils/errors");
const Patient               = require("../models/Patient");
const Report                = require("../models/Report");
const { canAccessPatient }  = require("../middleware/auth");
const { escapeRegex }       = require("../utils/validation");

async function createPatient(body) {
  const { name, dob, gender, phone, contact, medical_conditions, allergies, current_medications } = body;
  if (!name || !dob || !gender)
    throw new AppError("name, dob and gender are required", 400);

  return Patient.create({
    name,
    dob,
    gender,
    contact:             contact || { phone: phone || "", email: body.email || "" },
    medical_conditions:  Array.isArray(medical_conditions)  ? medical_conditions  : [],
    allergies:           Array.isArray(allergies)           ? allergies           : [],
    current_medications: Array.isArray(current_medications) ? current_medications : [],
  });
}

async function getPatient(patientId, user) {
  const patient = await Patient.findById(patientId);
  if (!patient) throw new AppError("Patient not found", 404);
  if (!(await canAccessPatient(user, patient._id))) throw new AppError("Access denied", 403);
  return patient;
}

async function updatePatientProfile(patientId, body, user) {
  const patient = await Patient.findById(patientId);
  if (!patient) throw new AppError("Patient not found", 404);
  if (!(await canAccessPatient(user, patient._id))) throw new AppError("Access denied", 403);

  const { allergies, current_medications, medical_conditions, dob, gender, profile_complete, phone } = body;
  const updates = { updated_at: new Date() };
  if (phone !== undefined) {
    const p = String(phone).replace(/[\s-]/g, "");
    if (p && !/^(\+92|0)3\d{9}$/.test(p)) throw new AppError("phone must be a Pakistani mobile number, e.g. 03001234567", 400);
    updates["contact.phone"] = p;
  }
  if (allergies)           updates.allergies           = allergies;
  if (current_medications) updates.current_medications = current_medications;
  if (medical_conditions)  updates.medical_conditions  = medical_conditions;

  // Sent by the mobile Complete Profile screen (Google sign-ups start without dob/gender)
  if (dob !== undefined) {
    const parsed = new Date(dob);
    if (Number.isNaN(parsed.getTime())) throw new AppError("dob must be a valid date", 400);
    updates.dob = parsed;
  }
  if (gender !== undefined) {
    if (typeof gender !== "string" || !gender.trim()) throw new AppError("gender must be a non-empty string", 400);
    updates.gender = gender.trim();
  }
  if (profile_complete !== undefined) updates.profile_complete = profile_complete === true;

  return Patient.findByIdAndUpdate(patientId, { $set: updates }, { new: true });
}

async function getPatientReports(patientId, user) {
  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);
  const { viewFor } = require("./reportService");
  // Doctors only get reports from their own consultations
  const { reportListFilter } = require("./reportAccessService");
  const reports = await Report.find({ patient_id: patientId, is_deleted: { $ne: true }, ...(await reportListFilter(user, patientId)) })
    .sort({ generated_at: -1 });
  return reports.map((r) => viewFor(user, r.toObject()));
}

// Date `years` years before now — patients born on/before this are at least `years` old.
function yearsAgo(years) {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d;
}

function parseDate(value, name) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new AppError(`${name} must be a valid date`, 400);
  return d;
}

async function listPatients({
  page = 1, limit = 20, search, gender, min_age, max_age,
  profile_complete, registered_from, registered_to,
} = {}) {
  const filter = {};
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [
      { name:            rx },
      { "contact.email": rx },
      { "contact.phone": rx },
    ];
  }

  if (gender) filter.gender = { $regex: `^${escapeRegex(gender)}$`, $options: "i" };

  if (min_age || max_age) {
    filter.dob = {};
    // older than min_age  → born on/before (now - min_age)
    if (min_age) filter.dob.$lte = yearsAgo(Number(min_age));
    // younger than max_age+1 → born after (now - (max_age + 1))
    if (max_age) filter.dob.$gt = yearsAgo(Number(max_age) + 1);
  }

  if (profile_complete === "true")  filter.profile_complete = true;
  if (profile_complete === "false") filter.profile_complete = { $ne: true };

  const from = parseDate(registered_from, "registered_from");
  const to   = parseDate(registered_to, "registered_to");
  if (from || to) {
    filter.created_at = {};
    if (from) filter.created_at.$gte = from;
    if (to) {
      to.setHours(23, 59, 59, 999); // include the whole end day
      filter.created_at.$lte = to;
    }
  }
  const skip    = (Number(page) - 1) * Number(limit);
  const total   = await Patient.countDocuments(filter);
  const results = await Patient.find(filter)
    .sort({ created_at: -1 })
    .skip(skip)
    .limit(Number(limit));
  return { total, page: Number(page), results };
}

module.exports = { createPatient, getPatient, updatePatientProfile, getPatientReports, listPatients };
