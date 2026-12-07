// =============================================================================
// Backend/services/reportAccessService.js — who may see a patient's AI reports
// and interview sessions (transcripts)
//
// The patient sees all their own; admins see everything. A doctor sees a report
// only when it belongs to one of their own confirmed/completed consultations —
// the report the patient booked with them (appointment.report_id) or a report
// created for that appointment (report.appointment_id). A session is visible to
// a doctor exactly when its report is.
//
// Being assigned to the patient is not enough on its own: consultations the
// patient had with other doctors stay private (same rule as scans, see
// scanAccessService.js).
// =============================================================================
const Appointment = require("../models/Appointment");
const Report      = require("../models/Report");
const { canAccessPatient } = require("../middleware/auth");
const { ACTIVE_STATUSES, doctorProfileIdOf } = require("./scanAccessService");

// Ids of this patient's reports that belong to the doctor's own consultations
async function doctorReportIds(doctorProfileId, patientId) {
  const appointments = await Appointment.find({
    doctor_id: doctorProfileId, patient_id: patientId, status: { $in: ACTIVE_STATUSES },
  }).select("_id report_id").lean();
  const booked = appointments.map((a) => a.report_id).filter(Boolean);
  const created = await Report.find({
    patient_id: patientId, appointment_id: { $in: appointments.map((a) => a._id) },
  }).distinct("_id");
  return [...booked, ...created];
}

// May this user see this report? (report needs _id, patient_id, appointment_id)
async function canSeeReport(user, report) {
  if (!report) return false;
  if (user.role !== "doctor") return canAccessPatient(user, report.patient_id);

  const doctorProfileId = await doctorProfileIdOf(user);
  if (!doctorProfileId) return false;
  const active = { doctor_id: doctorProfileId, status: { $in: ACTIVE_STATUSES } };
  if (await Appointment.exists({ report_id: report._id, ...active })) return true;
  return !!(report.appointment_id && (await Appointment.exists({ _id: report.appointment_id, ...active })));
}

// May this user see this interview session (and its transcript)?
async function canSeeSession(user, session) {
  if (!session) return false;
  if (user.role !== "doctor") return canAccessPatient(user, session.patient_id);
  const report = await Report.findOne({ session_id: session._id }).select("_id patient_id appointment_id").lean();
  return canSeeReport(user, report);
}

// Extra Mongo filter for listing one patient's reports: nothing for the patient
// or an admin; only the doctor's own consultations for a doctor.
async function reportListFilter(user, patientId) {
  if (user.role !== "doctor") return {};
  const doctorProfileId = await doctorProfileIdOf(user);
  return { _id: { $in: doctorProfileId ? await doctorReportIds(doctorProfileId, patientId) : [] } };
}

// Same for listing one patient's sessions
async function sessionListFilter(user, patientId) {
  if (user.role !== "doctor") return {};
  const doctorProfileId = await doctorProfileIdOf(user);
  if (!doctorProfileId) return { _id: { $in: [] } };
  const sessionIds = await Report.find({ _id: { $in: await doctorReportIds(doctorProfileId, patientId) } }).distinct("session_id");
  return { _id: { $in: sessionIds } };
}

module.exports = { canSeeReport, canSeeSession, reportListFilter, sessionListFilter };
