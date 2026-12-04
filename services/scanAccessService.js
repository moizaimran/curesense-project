// =============================================================================
// Backend/services/scanAccessService.js — who may see a patient's scan
//
// The patient sees all their own scans; admins see everything. A doctor sees a
// scan only when it belongs to one of their own confirmed/completed
// consultations with that patient:
//   · sent in that consultation's chat,
//   · uploaded after the interview whose report was booked with them, or
//   · explicitly shared with them by the patient (and not unshared since).
// Being assigned to the patient is not enough on its own.
// =============================================================================
const Appointment   = require("../models/Appointment");
const DoctorProfile = require("../models/DoctorProfile");
const Report        = require("../models/Report");

const ACTIVE_STATUSES = ["confirmed", "completed"];

async function doctorProfileIdOf(user) {
  if (user.role !== "doctor") return null;
  return (await DoctorProfile.findOne({ user_id: user._id }).select("_id").lean())?._id || null;
}

// Mongo filter for the scans a doctor may list for one patient (patientUserId = the patient's User id)
async function doctorScanFilter(doctorProfileId, patientId, patientUserId) {
  const appointments = await Appointment.find({ doctor_id: doctorProfileId, patient_id: patientId, status: { $in: ACTIVE_STATUSES } })
    .select("_id report_id").lean();
  const appointmentIds = appointments.map((a) => a._id);
  const reportIds = [
    ...appointments.map((a) => a.report_id).filter(Boolean),
    ...(await Report.find({ appointment_id: { $in: appointmentIds } }).distinct("_id")),
  ];
  return {
    user_id: patientUserId,
    deleted_at: null,
    $or: [
      { source: "chat", appointment_id: { $in: appointmentIds } },
      { source: "post_session", report_id: { $in: reportIds } },
      { shared_with: { $elemMatch: { appointment_id: { $in: appointmentIds }, doctor_id: doctorProfileId, revoked_at: null } } },
    ],
  };
}

// May this user see this scan record?
async function canSeeScan(record, user) {
  if (!record) return false;
  if (String(record.user_id) === String(user._id)) return true;
  if (user.role === "admin") return true;

  const doctorProfileId = await doctorProfileIdOf(user);
  if (!doctorProfileId) return false;
  const active = { doctor_id: doctorProfileId, status: { $in: ACTIVE_STATUSES } };

  if (record.source === "chat" && record.appointment_id) {
    if (await Appointment.exists({ _id: record.appointment_id, ...active })) return true;
  }

  const sharedAppointments = (record.shared_with || [])
    .filter((s) => !s.revoked_at && String(s.doctor_id) === String(doctorProfileId))
    .map((s) => s.appointment_id);
  if (sharedAppointments.length && (await Appointment.exists({ _id: { $in: sharedAppointments }, ...active }))) return true;

  if (record.source === "post_session" && record.report_id) {
    if (await Appointment.exists({ report_id: record.report_id, ...active })) return true;
    const report = await Report.findById(record.report_id).select("appointment_id").lean();
    if (report?.appointment_id && (await Appointment.exists({ _id: report.appointment_id, ...active }))) return true;
  }
  return false;
}

module.exports = { ACTIVE_STATUSES, doctorProfileIdOf, doctorScanFilter, canSeeScan };
