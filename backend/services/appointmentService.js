const { AppError }            = require("../utils/errors");
const { normalizeCalendarDate } = require("../utils/date");
const { canAccessPatient }    = require("../middleware/auth");
const DoctorProfile           = require("../models/DoctorProfile");
const DoctorAvailability      = require("../models/DoctorAvailability");
const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");
const Appointment             = require("../models/Appointment");
const Report                  = require("../models/Report");
const Session                 = require("../models/Session");
const Patient                 = require("../models/Patient");
const User                    = require("../models/User");
const { escapeRegex }         = require("../utils/validation");
const paymentService          = require("./paymentService");
const activity                = require("./activityNotifications");
const storage                 = require("./storageService");

const TEST_UPLOAD_MAX_MB = 15;

// Attach session_name to a list of plain-object or Mongoose appointments
async function _attachSessionNames(appointments) {
  const reportIds = appointments.map(a => a.report_id).filter(Boolean).map(id => id._id ?? id);
  if (!reportIds.length) return;
  const reports  = await Report.find({ _id: { $in: reportIds } }).select("session_id").lean();
  const sessions = await Session.find({ _id: { $in: reports.map(r => r.session_id).filter(Boolean) } })
    .select("session_name").lean();
  const nameById    = new Map(sessions.map(s => [String(s._id), s.session_name || ""]));
  const sessionByReport = new Map(reports.map(r => [String(r._id), String(r.session_id)]));
  for (const a of appointments) {
    const rid = a.report_id?._id ?? a.report_id;
    const sid = rid ? sessionByReport.get(String(rid)) : null;
    a.session_name = sid ? (nameById.get(sid) || null) : null;
  }
}

// Allowed keys for doctor feedback — prevents arbitrary data being stored
const FEEDBACK_ALLOWED_KEYS = new Set([
  "diagnosis", "notes", "recommendation", "tests_requested",
  "follow_up_date", "prescription", "referral",
]);

// ── Private helpers ────────────────────────────────────────────────────────────

function toMinutes(t) {
  if (!t || typeof t !== "string") return NaN;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

// The doctor's online hours on a date: the one-off window set for that day,
// or (older records) the recurring weekly window. null = not working that day.
// Patients book the whole window; there are no fixed-length slots.
function _onlineWindow(avail, requestedDate, exception) {
  if (!avail) return null;
  if (exception && !exception.available) return null;
  if (exception?.custom_hours) return exception.custom_hours;
  const [year, month, day] = requestedDate.split("-").map(Number);
  const dow = new Date(year, month - 1, day).getDay();
  return (avail.weekly_schedule || []).find(s => Number(s.day_of_week) === dow) || null;
}

function _insideWindow(slot, win) {
  const reqStart = toMinutes(slot.start_time);
  const reqEnd   = toMinutes(slot.end_time);
  if (!Number.isFinite(reqStart) || !Number.isFinite(reqEnd) || reqEnd <= reqStart) return false;
  return reqStart >= toMinutes(win.start_time) && reqEnd <= toMinutes(win.end_time);
}

// ── POST /api/appointments ────────────────────────────────────────────────────

async function createAppointment(body, user) {
  const { doctor_profile_id, slot, report_id } = body;

  if (!doctor_profile_id || !slot?.date || !slot?.start_time || !slot?.end_time || !report_id)
    throw new AppError("doctor_profile_id, slot (date, start_time, end_time), and report_id are required", 400);

  const requestedDate = normalizeCalendarDate(slot.date);
  if (!requestedDate) throw new AppError("Invalid date format. Expected YYYY-MM-DD", 400);

  const normalizedSlot = { date: requestedDate, start_time: slot.start_time, end_time: slot.end_time };

  const patientId = user.patient_id;
  if (!patientId) throw new AppError("No patient profile linked to this account", 400);

  const report = await Report.findById(report_id);
  if (!report) throw new AppError("Report not found", 404);
  if (report.patient_id.toString() !== patientId.toString())
    throw new AppError("This report does not belong to you", 403);
  if (report.appointment_id) {
    const linkedAppt = await Appointment.findById(report.appointment_id).select("status").lean();
    const terminal = ["cancelled", "rejected", "no_show"];
    if (linkedAppt && !terminal.includes(linkedAppt.status)) {
      throw new AppError("This report is already linked to an appointment", 409);
    }
    // Stale link (appointment gone or in terminal state) — clean it up silently
    await Report.findByIdAndUpdate(report._id, { $unset: { appointment_id: "" } });
    report.appointment_id = null;
  }

  const doctor = await DoctorProfile.findById(doctor_profile_id);
  if (!doctor) throw new AppError("Doctor not found", 404);
  if (doctor.status !== "verified") throw new AppError("This doctor is not yet verified", 400);

  // Release this doctor's expired unpaid bookings so their slots are free again
  await paymentService.expireUnpaidAppointments({ doctorId: doctor._id });

  // Booking is for the doctor's online hours that day (optionally capped)
  const avail = await DoctorAvailability.findOne({ doctor_id: doctor._id });
  const exceptionForDate = (avail?.exceptions || []).find(
    ex => normalizeCalendarDate(ex.date) === requestedDate
  );
  if (exceptionForDate && !exceptionForDate.available)
    throw new AppError("Doctor is unavailable on this date", 400);

  const win = _onlineWindow(avail, requestedDate, exceptionForDate);
  if (!win || !_insideWindow(normalizedSlot, win))
    throw new AppError("Requested time is outside the doctor's availability", 400);

  // Every booking that day holds the same window
  normalizedSlot.start_time = win.start_time;
  normalizedSlot.end_time   = win.end_time;

  if (exceptionForDate?.max_patients) {
    const bookedCount = await Appointment.countDocuments({
      doctor_id: doctor._id,
      "requested_slot.date": requestedDate,
      status: { $in: ["confirmed", "pending_admin_review", "awaiting_payment"] },
    });
    if (bookedCount >= exceptionForDate.max_patients)
      throw new AppError("This day is fully booked — please choose another date", 409);
  }

  const assignment = await PatientDoctorAssignment.findOneAndUpdate(
    { patient_id: patientId, doctor_id: doctor._id },
    { $setOnInsert: { patient_id: patientId, doctor_id: doctor._id, status: "pending" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  // Paid bookings start in awaiting_payment — the slot is held while the patient
  // pays. Once payment is confirmed, paymentService transitions the appointment
  // to pending_admin_review so the admin can review it.
  // Free first-visits need admin review; free repeat-visits auto-confirm.
  const payment       = paymentService.initialPayment(doctor);
  const isRepeatVisit = assignment.status === "active";
  let appointmentStatus;
  if (payment.required) {
    appointmentStatus = "awaiting_payment";
  } else if (!isRepeatVisit) {
    appointmentStatus = "pending_admin_review";
  } else {
    appointmentStatus = "confirmed";
  }
  const needsReview = appointmentStatus === "pending_admin_review";

  const appointment = await Appointment.create({
    patient_id:     patientId,
    doctor_id:      doctor._id,
    assignment_id:  assignment._id,
    requested_slot: { date: requestedDate, start_time: normalizedSlot.start_time, end_time: normalizedSlot.end_time },
    status:         appointmentStatus,
    report_id:      report._id,
    payment,
  });

  await Report.findByIdAndUpdate(report._id, { $set: { appointment_id: appointment._id } });

  return {
    appointment,
    assignment_status:     assignment.status,
    requires_admin_review: needsReview,
    payment_required:      payment.required,
  };
}

// ── GET /api/appointments/:id ─────────────────────────────────────────────────

async function getAppointmentById(id, user) {
  const appointment = await Appointment.findById(id)
    .populate("patient_id", "name dob gender contact allergies current_medications profile_photo_url")
    .populate({
      path: "doctor_id",
      select: "specialty hospital_clinic location.city profile_photo_url user_id",
      populate: { path: "user_id", select: "name" },
    });

  if (!appointment) throw new AppError("Appointment not found", 404);

  if (user.role === "patient") {
    if (appointment.patient_id._id.toString() !== user.patient_id?.toString())
      throw new AppError("Access denied", 403);
  } else if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id");
    if (!profile || appointment.doctor_id._id.toString() !== profile._id.toString())
      throw new AppError("Access denied", 403);
    if (!(await canAccessPatient(user, appointment.patient_id._id || appointment.patient_id)))
      throw new AppError("Access denied — appointment pending admin approval", 403);

    if (!appointment.doctor_viewed || appointment.has_new_test_upload) {
      await Appointment.findByIdAndUpdate(appointment._id, {
        doctor_viewed:       true,
        has_new_test_upload: false,
      });
    }
  }

  // Attach session name from the linked report
  const plain = appointment.toObject();
  await _attachSessionNames([plain]);
  return plain;
}

// ── GET /api/appointments/my (patient) ───────────────────────────────────────

async function getMyAppointments(user, query) {
  const patientId = user.patient_id;
  if (!patientId) throw new AppError("No patient profile linked to this account", 400);

  const filter = { patient_id: patientId };
  if (query.status) filter.status = query.status;

  const appointments = await Appointment.find(filter)
    .populate({
      path: "doctor_id",
      select: "specialty hospital_clinic location contact user_id profile_photo_url",
      populate: { path: "user_id", select: "name" },
    })
    .sort({ "requested_slot.date": -1 })
    .lean();
  await _attachSessionNames(appointments);
  return appointments;
}

// ── GET /api/appointments/doctor ─────────────────────────────────────────────

async function getDoctorAppointments(userId, query) {
  const profile = await DoctorProfile.findOne({ user_id: userId });
  if (!profile) throw new AppError("Doctor profile not found", 404);

  const { status } = query;
  if (status === "pending_admin_review" || status === "awaiting_payment") return [];

  const filter = {
    doctor_id: profile._id,
    status: { $nin: ["pending_admin_review", "awaiting_payment"] },
  };
  if (status) filter.status = status;

  return Appointment.find(filter)
    .populate("patient_id", "name dob gender contact rating profile_photo_url")
    .sort({ "requested_slot.date": -1 });
}

// ── GET /api/admin/appointments ───────────────────────────────────────────────

const APPOINTMENT_STATUSES = Appointment.schema.path("status").enumValues;

async function adminGetAppointments({
  status = "pending_admin_review", search, specialty, doctor_id,
  date_from, date_to, payment_status, page = 1, limit = 50,
} = {}) {
  await paymentService.expireUnpaidAppointments();

  const filter = {};

  if (payment_status) {
    const list = String(payment_status).split(",").map((s) => s.trim()).filter(Boolean);
    filter["payment.status"] = list.length === 1 ? list[0] : { $in: list };
  }

  // status: a single value, a comma-separated list, or "all"
  if (status && status !== "all") {
    const list = String(status).split(",").map((s) => s.trim()).filter(Boolean);
    const bad  = list.filter((s) => !APPOINTMENT_STATUSES.includes(s));
    if (bad.length) throw new AppError(`Invalid status: ${bad.join(", ")}`, 400);
    filter.status = list.length === 1 ? list[0] : { $in: list };
  }

  // Requested-slot date range (slot dates are YYYY-MM-DD strings, so string compare works)
  const from = normalizeCalendarDate(date_from);
  const to   = normalizeCalendarDate(date_to);
  if (from || to) {
    filter["requested_slot.date"] = {};
    if (from) filter["requested_slot.date"].$gte = from;
    if (to)   filter["requested_slot.date"].$lte = to;
  }

  if (doctor_id) {
    if (!require("mongoose").isValidObjectId(doctor_id)) throw new AppError("doctor_id is not a valid id", 400);
    filter.doctor_id = doctor_id;
  }

  // Specialty narrows the doctor set
  let doctorIds = null;
  if (specialty) {
    const docs = await DoctorProfile.find({ specialty: { $regex: escapeRegex(specialty), $options: "i" } }).select("_id").lean();
    doctorIds = docs.map((d) => d._id);
  }

  // Free-text search on patient name / email or doctor name
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    const [patients, users] = await Promise.all([
      Patient.find({ $or: [{ name: rx }, { "contact.email": rx }] }).select("_id").lean(),
      User.find({ name: rx, role: "doctor" }).select("_id").lean(),
    ]);
    const nameDocs = await DoctorProfile.find({ user_id: { $in: users.map((u) => u._id) } }).select("_id").lean();
    filter.$or = [
      { patient_id: { $in: patients.map((p) => p._id) } },
      { doctor_id:  { $in: nameDocs.map((d) => d._id) } },
    ];
  }

  if (doctorIds) {
    filter.doctor_id = filter.doctor_id
      ? { $in: doctorIds.filter((id) => String(id) === String(filter.doctor_id)) }
      : { $in: doctorIds };
  }

  const skip  = (Number(page) - 1) * Number(limit);
  const total = await Appointment.countDocuments(filter);
  const docs  = await Appointment.find(filter)
    .populate("patient_id", "name dob gender contact rating profile_photo_url")
    .populate({ path: "doctor_id", select: "specialty hospital_clinic pmdc_number location contact user_id", populate: { path: "user_id", select: "name" } })
    // Pending queue: oldest request first. Everything else: latest slot first.
    .sort(filter.status === "pending_admin_review" ? { created_at: 1 } : { "requested_slot.date": -1, created_at: -1 })
    .skip(skip)
    .limit(Number(limit));
  return { total, page: Number(page), results: docs };
}

// ── PATCH /api/admin/appointments/:id/review ──────────────────────────────────

async function adminReviewAppointment(id, { decision, rejection_reason }, adminUserId) {
  if (!["approve", "reject"].includes(decision))
    throw new AppError("decision must be 'approve' or 'reject'", 400);

  const appointment = await Appointment.findById(id);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.status !== "pending_admin_review")
    throw new AppError(`Appointment is already ${appointment.status}`, 409);

  appointment.reviewed_by = adminUserId;
  appointment.reviewed_at = new Date();

  if (decision === "approve") {
    // The admin verifies the advance payment as part of approving
    if (!paymentService.isReadyForApproval(appointment.payment))
      throw new AppError("Payment has not been received for this appointment yet", 409);
    if (appointment.payment?.required) {
      appointment.payment.status      = "verified";
      appointment.payment.verified_at = new Date();
      appointment.payment.verified_by = adminUserId;
    }
    appointment.status = "confirmed";
    await appointment.save();

    const assignment = await PatientDoctorAssignment.findById(appointment.assignment_id);
    if (assignment && assignment.status !== "active") {
      assignment.status = "active";
      if (!assignment.first_appointment_id) assignment.first_appointment_id = appointment._id;
      assignment.activated_at = new Date();
      await assignment.save();
    }
    activity.appointmentApproved(appointment);
  } else {
    if (!rejection_reason?.trim()) throw new AppError("rejection_reason is required when rejecting", 400);
    appointment.status           = "rejected";
    appointment.rejection_reason = rejection_reason.trim();
    if (appointment.payment?.required)
      appointment.payment.status = paymentService.statusAfterRelease(appointment.payment);
    await appointment.save();
    if (appointment.report_id) {
      await Report.findByIdAndUpdate(appointment.report_id, { $unset: { appointment_id: "" } });
    }
    activity.appointmentRejected(appointment);
  }

  return { appointment };
}

// ── GET /api/patients/:id/appointments ───────────────────────────────────────

async function getPatientAppointmentHistory(patientId, query, user) {
  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);

  const filter = { patient_id: patientId };
  if (query.doctor_id) filter.doctor_id = query.doctor_id;
  if (query.status)    filter.status    = query.status;

  return Appointment.find(filter)
    .populate({ path: "doctor_id", select: "specialty hospital_clinic profile_photo_url user_id", populate: { path: "user_id", select: "name" } })
    .sort({ "requested_slot.date": -1 });
}

// ── POST /api/appointments/:id/queries ───────────────────────────────────────

// Consultation chat lives in services/messagingService.js (access rules,
// duplicate protection, read receipts, live updates).
async function addQuery(appointmentId, body, user) {
  return require("./messagingService").sendMessage(appointmentId, body, user);
}

async function markQueriesRead(appointmentId, user) {
  return require("./messagingService").markRead(appointmentId, user);
}

// ── POST /api/appointments/:id/feedback ──────────────────────────────────────

async function submitFeedback(appointmentId, body, userId) {
  const profile = await DoctorProfile.findOne({ user_id: userId }).select("_id");
  if (!profile) throw new AppError("Doctor profile not found", 404);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.doctor_id.toString() !== profile._id.toString())
    throw new AppError("Access denied", 403);

  // Build feedback from allowlisted keys only
  const feedbackData = {};
  for (const key of FEEDBACK_ALLOWED_KEYS) {
    if (body[key] !== undefined) feedbackData[key] = body[key];
  }
  if (!Object.keys(feedbackData).length)
    throw new AppError(`feedback must include at least one of: ${[...FEEDBACK_ALLOWED_KEYS].join(", ")}`, 400);

  const feedback = { ...feedbackData, submitted_at: new Date(), submitted_by: userId };
  const updated  = await Appointment.findByIdAndUpdate(
    appointmentId, { $set: { feedback } }, { new: true }
  );
  return { feedback: updated.feedback };
}

// ── POST /api/appointments/:id/complete ──────────────────────────────────────

async function completeAppointment(appointmentId, userId) {
  const profile = await DoctorProfile.findOne({ user_id: userId }).select("_id");
  if (!profile) throw new AppError("Doctor profile not found", 404);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.doctor_id.toString() !== profile._id.toString())
    throw new AppError("Access denied", 403);
  if (appointment.status !== "confirmed")
    throw new AppError(`Cannot complete an appointment with status '${appointment.status}'`, 409);

  const updated = await Appointment.findByIdAndUpdate(
    appointment._id, { $set: { status: "completed", completed_at: new Date() } }, { new: true }
  );

  // Fire-and-forget: generate discharge summary asynchronously; never blocks the response.
  const { generateAndSave } = require("./dischargeSummaryService");
  generateAndSave(appointment._id.toString()).catch(() => {}); // errors already logged inside

  return { appointment: updated };
}

// Detects file type from first magic bytes — only JPEG, PNG, and PDF accepted
function _detectTestFileType(base64) {
  const buf = Buffer.from(base64.slice(0, 20), "base64");
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF)                     return "jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return "png";
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "pdf";
  return "unknown";
}

// ── POST /api/appointments/:id/test-uploads ───────────────────────────────────

async function uploadTestResult(appointmentId, body, user) {
  const { file_base64, original_filename, test_name } = body;

  if (!file_base64) throw new AppError("file_base64 is required", 400);

  const approxBytes = (file_base64.length * 3) / 4;
  if (approxBytes > TEST_UPLOAD_MAX_MB * 1024 * 1024)
    throw new AppError(`File must be under ${TEST_UPLOAD_MAX_MB}MB`, 400);

  const detectedType = _detectTestFileType(file_base64);
  if (detectedType === "unknown")
    throw new AppError("Only JPEG, PNG, and PDF files are accepted for test results.", 422);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.patient_id.toString() !== user.patient_id?.toString())
    throw new AppError("Access denied", 403);

  const isImage   = detectedType !== "pdf";
  const mediaType = { jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" }[detectedType];

  let fileRef;
  try {
    fileRef = await storage.putObject(`appointments/${appointmentId}/tests`, Buffer.from(file_base64, "base64"), { contentType: mediaType });
  } catch {
    throw new AppError("Failed to upload file — please try again", 502);
  }

  const entry = {
    test_name:         test_name?.trim() || "",
    file_url:          fileRef,
    file_type:         isImage ? "image" : "raw",
    original_filename: original_filename || "",
    uploaded_at:       new Date(),
  };

  const updated = await Appointment.findByIdAndUpdate(
    appointmentId,
    { $push: { test_uploads: entry }, $set: { has_new_test_upload: true } },
    { new: true }
  );
  const lastUpload = updated.test_uploads[updated.test_uploads.length - 1];
  activity.testResultUploaded(appointment, lastUpload?.test_name);
  return { upload: lastUpload, has_new_test_upload: updated.has_new_test_upload };
}

// ── PATCH /api/appointments/:id/test-uploads/read ────────────────────────────

async function markTestUploadsRead(appointmentId, userId) {
  const profile = await DoctorProfile.findOne({ user_id: userId }).select("_id");
  if (!profile) throw new AppError("Doctor profile not found", 404);

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.doctor_id.toString() !== profile._id.toString())
    throw new AppError("Access denied", 403);

  await Appointment.updateOne({ _id: appointmentId }, { $set: { has_new_test_upload: false } });
  return { message: "Test uploads marked as read" };
}

// ── POST /api/appointments/:id/cancel ────────────────────────────────────────

async function cancelAppointment(appointmentId, user) {
  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw new AppError("Appointment not found", 404);
  if (appointment.patient_id.toString() !== user.patient_id?.toString())
    throw new AppError("Access denied", 403);
  if (!["confirmed", "pending_admin_review", "awaiting_payment"].includes(appointment.status))
    throw new AppError(`Cannot cancel an appointment with status '${appointment.status}'`, 409);

  appointment.status = "cancelled";
  if (appointment.payment?.required)
    appointment.payment.status = paymentService.statusAfterRelease(appointment.payment);
  await appointment.save();

  await PatientDoctorAssignment.findByIdAndUpdate(
    appointment.assignment_id, { $set: { status: "terminated" } }
  );

  // Unlink the report so the patient can use it to book a new appointment
  if (appointment.report_id) {
    await Report.findByIdAndUpdate(appointment.report_id, { $unset: { appointment_id: "" } });
  }

  return { message: "Appointment cancelled and doctor access revoked", appointment };
}

// ── GET /api/appointments/:id/discharge-summary ───────────────────────────────

// ── PATCH /api/appointments/:id/seen-completed ───────────────────────────────
// Called when the patient opens the detail screen of a completed appointment.
// Sets patient_seen_completed_at once (idempotent after first call).

async function markCompletedSeen(appointmentId, user) {
  const appt = await Appointment.findById(appointmentId);
  if (!appt) throw new AppError("Appointment not found", 404);
  if (appt.patient_id.toString() !== user.patient_id?.toString())
    throw new AppError("Access denied", 403);
  if (appt.status !== "completed" || appt.patient_seen_completed_at) return { ok: true };
  await Appointment.findByIdAndUpdate(appointmentId, { $set: { patient_seen_completed_at: new Date() } });
  return { ok: true };
}

async function getAppointmentDischargeSummary(appointmentId, user) {
  const appt = await Appointment.findById(appointmentId);
  if (!appt) throw new AppError("Appointment not found", 404);

  if (user.role === "patient") {
    if (appt.patient_id.toString() !== user.patient_id?.toString())
      throw new AppError("Access denied", 403);
  } else if (user.role === "doctor") {
    const profile = await DoctorProfile.findOne({ user_id: user._id }).select("_id");
    if (!profile || appt.doctor_id.toString() !== profile._id.toString())
      throw new AppError("Access denied", 403);
  }

  const { getForAppointment } = require("./dischargeSummaryService");
  const doc = await getForAppointment(appointmentId);
  return { discharge_summary: doc || null };
}

module.exports = {
  createAppointment,
  getMyAppointments,
  getAppointmentById,
  getDoctorAppointments,
  adminGetAppointments,
  adminReviewAppointment,
  getPatientAppointmentHistory,
  addQuery,
  markQueriesRead,
  submitFeedback,
  uploadTestResult,
  markTestUploadsRead,
  completeAppointment,
  cancelAppointment,
  markCompletedSeen,
  getAppointmentDischargeSummary,
};
