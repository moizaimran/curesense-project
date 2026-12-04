const bcrypt             = require("bcryptjs");
const { uploadProfilePhoto } = require("./photoService");
const storage            = require("./storageService");
const { AppError }       = require("../utils/errors");
const { isStrongPassword, WEAK_PASSWORD_MESSAGE, validateEmail, escapeRegex } = require("../utils/validation");
const { normalizeCalendarDate, todayCalendarDate } = require("../utils/date");
const { isValidSpecialty } = require("../constants/specialties");
const { verifyDoctor }   = require("./pmdcService");
const { sendDoctorRegistrationEmail, sendDoctorApprovalEmail, sendDoctorRejectionEmail } = require("./emailService");

const INVALID_SPECIALTY = "specialty must be one of the listed specialties (GET /api/doctors/specialties)";
const User               = require("../models/User");
const DoctorProfile      = require("../models/DoctorProfile");
const DoctorAvailability = require("../models/DoctorAvailability");

// ── POST /api/doctors/register ────────────────────────────────────────────────

async function registerDoctor(body) {
  const {
    firstName, lastName, email, phone, password, confirmPassword,
    pmdc_number, specialty, sub_specialty, gender,
    hospital_clinic, experience_years, city, address, education,
    name_as_per_cnic, father_name_as_per_cnic, cnic_image_url,
    selfie_url, face_similarity_score, face_confidence_band,
  } = body;

  if (!firstName || !lastName || !email || !phone || !password || !pmdc_number || !specialty || !gender || !city)
    throw new AppError("firstName, lastName, email, phone, password, pmdc_number, specialty, gender and city are required", 400);
  if (!name_as_per_cnic || !father_name_as_per_cnic)
    throw new AppError("name_as_per_cnic and father_name_as_per_cnic (as on your CNIC) are required", 400);
  if (typeof email !== "string" || !validateEmail(email.toLowerCase().trim()))
    throw new AppError("Invalid email format", 400);
  if (!isStrongPassword(password))
    throw new AppError(WEAK_PASSWORD_MESSAGE, 400);
  if (password !== confirmPassword)
    throw new AppError("Passwords do not match", 400);
  if (!["male", "female"].includes(gender))
    throw new AppError("gender must be 'male' or 'female'", 400);
  if (!isValidSpecialty(specialty))
    throw new AppError(INVALID_SPECIALTY, 400);
  const normalizedEmail = email.toLowerCase().trim();
  if (await User.findOne({ email: normalizedEmail }))
    throw new AppError("Email already registered", 409);
  if (await DoctorProfile.findOne({ pmdc_number: String(pmdc_number).toUpperCase() }))
    throw new AppError("PMDC number already registered", 409);

  // CNIC / selfie must be the uploads this registration flow made (see doctorController)
  const cnicRef   = cnic_image_url ? storage.refFromClientValue(cnic_image_url, "doctor-registrations/cnic/") : null;
  const selfieRef = selfie_url     ? storage.refFromClientValue(selfie_url,     "doctor-registrations/selfies/") : null;
  if ((cnic_image_url && !cnicRef) || (selfie_url && !selfieRef))
    throw new AppError("Your CNIC or selfie upload has expired — please upload them again", 400);

  // Unapproved doctors are gated by DoctorProfile.status (the portal checks it after sign-in).
  const name = `${firstName.trim()} ${lastName.trim()}`;
  const password_hash = await bcrypt.hash(password, process.env.NODE_ENV === "test" ? 4 : 12);
  const user = await User.create({ name, email: normalizedEmail, role: "doctor", password_hash, email_verified: false });

  let profile;
  try {
    profile = await DoctorProfile.create({
      user_id:                user._id,
      pmdc_number,
      name_as_per_cnic:        name_as_per_cnic.trim(),
      father_name_as_per_cnic: father_name_as_per_cnic.trim(),
      specialty,
      sub_specialty:          sub_specialty || "",
      gender,
      location:               { city, address: address || "" },
      contact:                { phone, email: normalizedEmail },
      education:              Array.isArray(education) ? education : [],
      experience_years:       experience_years ? Number(experience_years) : 0,
      hospital_clinic:        hospital_clinic       || "",
      cnic_image_url:         "",
      selfie_url:             "",
      face_similarity_score:  face_similarity_score ?? null,
      face_confidence_band:   face_confidence_band  || null,
    });
  } catch (err) {
    await User.findByIdAndDelete(user._id);
    throw err;
  }

  await DoctorAvailability.create({ doctor_id: profile._id });

  // Move the identity images out of the temporary registration folder
  try {
    const identity = {};
    if (cnicRef)   identity.cnic_image_url = await storage.moveObject(cnicRef,   `doctors/${profile._id}/cnic`);
    if (selfieRef) identity.selfie_url     = await storage.moveObject(selfieRef, `doctors/${profile._id}/selfie`);
    if (Object.keys(identity).length) await DoctorProfile.updateOne({ _id: profile._id }, { $set: identity });
  } catch (err) {
    await DoctorAvailability.deleteOne({ doctor_id: profile._id });
    await DoctorProfile.findByIdAndDelete(profile._id);
    await User.findByIdAndDelete(user._id);
    console.error("[registerDoctor] identity image move failed:", err.message);
    throw new AppError("Could not save your CNIC and selfie — please try again", 502);
  }

  // Verification link (fire-and-forget) — registration never fails because email is slow
  require("./authService").sendVerificationEmail(user)
    .catch((err) => console.error("[registerDoctor] verification email failed:", err.message));

  // Fire-and-forget — PMDC check runs in background after registration responds.
  // Registration never fails because of PMDC being slow or unreachable.
  verifyDoctor({
    pmdcNumber:         pmdc_number,
    nameFromCnic:       name_as_per_cnic,
    fatherNameFromCnic: father_name_as_per_cnic,
    typedName:          `${firstName.trim()} ${lastName.trim()}`,
    specialty,
  }).then((result) =>
    DoctorProfile.findByIdAndUpdate(profile._id, {
      pmdc_verification: {
        pmdc_found:       result.pmdc_found,
        pmdc_name:        result.pmdc_name        || "",
        pmdc_father_name: result.pmdc_father_name || "",
        pmdc_status:      result.pmdc_status      || "",
        confidence:       result.confidence,
        decision:         result.decision,
        breakdown:        result.breakdown,
        checked_at:       new Date(),
      },
    })
  ).catch((err) => console.error("[registerDoctor] PMDC check failed:", err.message));

  // Send registration confirmation email (fire-and-forget)
  sendDoctorRegistrationEmail(normalizedEmail, name).catch((err) =>
    console.error("[registerDoctor] registration email failed:", err.message)
  );

  return {
    user: {
      id:             user._id,
      name:           user.name,
      email:          user.email,
      role:           user.role,
      patient_id:     null,
      doctor_profile: { id: profile._id, status: profile.status, specialty: profile.specialty },
    },
  };
}

// ── GET /api/doctors ──────────────────────────────────────────────────────────

// Day-of-week (0 = Sunday) for a YYYY-MM-DD string, timezone-independent.
function dayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// DoctorProfile ids that are working on `dateStr`: either a weekly slot on
// that weekday with no day-off exception, or an extra-session exception.
async function doctorIdsAvailableOn(dateStr) {
  const dow = dayOfWeek(dateStr);
  const rows = await DoctorAvailability.find({
    $or: [
      { "weekly_schedule.day_of_week": dow },
      { exceptions: { $elemMatch: { date: dateStr, available: true } } },
    ],
  }).select("doctor_id weekly_schedule exceptions").lean();

  return rows
    .filter((r) => {
      const exc = (r.exceptions || []).find((e) => e.date === dateStr);
      if (exc) return exc.available;
      return (r.weekly_schedule || []).some((w) => w.day_of_week === dow);
    })
    .map((r) => r.doctor_id);
}

const DOCTOR_SORTS = {
  experience: { experience_years: -1 },
  newest:     { created_at: -1 },
  rating:     { "rating.average": -1, "rating.count": -1 },
  fee_low:    { consultation_fee: 1, experience_years: -1 },
};

async function searchDoctors(query) {
  const {
    q, specialty, sub_specialty, gender, city, hospital_clinic,
    min_experience, max_experience, education_degree, available_on, min_rating, min_fee, max_fee,
    sort = "experience",
    page = 1, limit = 20,
  } = query;

  const filter = { status: "verified" };

  // Free-text search across doctor name, specialty and hospital
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    const users = await User.find({ name: rx, role: "doctor" }).select("_id").lean();
    filter.$or = [
      { user_id: { $in: users.map((u) => u._id) } },
      { specialty: rx },
      { hospital_clinic: rx },
    ];
  }

  const availableDate = normalizeCalendarDate(available_on);
  if (available_on && !availableDate) throw new AppError("available_on must be YYYY-MM-DD", 400);
  if (availableDate) filter._id = { $in: await doctorIdsAvailableOn(availableDate) };

  if (min_rating) {
    const r = Number(min_rating);
    if (!(r >= 1 && r <= 5)) throw new AppError("min_rating must be between 1 and 5", 400);
    filter["rating.average"] = { $gte: r };
  }

  // Fee range (PKR) — either end optional; patients can type their own amounts
  const feeBound = (v, name) => {
    if (v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new AppError(`${name} must be a positive number`, 400);
    return n;
  };
  const minFee = feeBound(min_fee, "min_fee");
  const maxFee = feeBound(max_fee, "max_fee");
  if (minFee !== null && maxFee !== null && minFee > maxFee)
    throw new AppError("min_fee must not be more than max_fee", 400);
  if (minFee !== null || maxFee !== null) {
    filter.consultation_fee = {};
    if (minFee !== null) filter.consultation_fee.$gte = minFee;
    if (maxFee !== null) filter.consultation_fee.$lte = maxFee;
  }
  if (specialty)       filter.specialty              = { $regex: escapeRegex(specialty),       $options: "i" };
  if (sub_specialty)   filter.sub_specialty          = { $regex: escapeRegex(sub_specialty),   $options: "i" };
  if (gender)          filter.gender                 = gender;
  if (city)            filter["location.city"]       = { $regex: escapeRegex(city),            $options: "i" };
  if (hospital_clinic) filter.hospital_clinic        = { $regex: escapeRegex(hospital_clinic), $options: "i" };
  if (min_experience || max_experience) {
    filter.experience_years = {};
    if (min_experience) filter.experience_years.$gte = Number(min_experience);
    if (max_experience) filter.experience_years.$lte = Number(max_experience);
  }
  if (education_degree) filter["education.degree"] = { $regex: escapeRegex(education_degree), $options: "i" };

  const skip  = (Number(page) - 1) * Number(limit);
  const total = await DoctorProfile.countDocuments(filter);
  const docs  = await DoctorProfile.find(filter)
    .select("-pmdc_certificate_url -rejection_reason -verified_by")
    .populate("user_id", "name")
    .sort(DOCTOR_SORTS[sort] || DOCTOR_SORTS.experience)
    .skip(skip)
    .limit(Number(limit));

  return { total, page: Number(page), results: docs };
}

// ── GET /api/doctors/me ───────────────────────────────────────────────────────

async function getMyProfile(userId) {
  const profile = await DoctorProfile.findOne({ user_id: userId })
    .populate("user_id", "name email created_at");
  if (!profile) throw new AppError("Doctor profile not found", 404);
  return profile;
}

// ── PATCH /api/doctors/me ─────────────────────────────────────────────────────

async function updateMyProfile(userId, body) {
  const { specialty, sub_specialty, hospital_clinic, experience_years, location, contact, consultation_fee } = body;
  const update = {};
  if (specialty !== undefined && !isValidSpecialty(specialty))
    throw new AppError(INVALID_SPECIALTY, 400);
  if (specialty         !== undefined) update.specialty              = specialty;
  if (sub_specialty     !== undefined) update.sub_specialty          = sub_specialty;
  if (hospital_clinic   !== undefined) update.hospital_clinic        = hospital_clinic;
  if (experience_years  !== undefined) update.experience_years       = Number(experience_years);
  if (location?.city    !== undefined) update["location.city"]       = location.city;
  if (location?.address !== undefined) update["location.address"]    = location.address;
  if (contact?.phone    !== undefined) update["contact.phone"]       = contact.phone;
  if (consultation_fee  !== undefined) {
    const fee = Number(consultation_fee);
    if (!Number.isInteger(fee) || fee < 0 || fee > 100000)
      throw new AppError("consultation_fee must be a whole number of rupees between 0 and 100,000", 400);
    update.consultation_fee = fee;
  }

  const profile = await DoctorProfile.findOneAndUpdate(
    { user_id: userId },
    { $set: update },
    { new: true }
  ).populate("user_id", "name email created_at");

  if (!profile) throw new AppError("Doctor profile not found", 404);
  return profile;
}

// ── GET /api/doctors/:id ──────────────────────────────────────────────────────

async function getDoctorById(id) {
  const profile = await DoctorProfile.findById(id)
    .select("-pmdc_certificate_url -rejection_reason -verified_by")
    .populate("user_id", "name");
  if (!profile) throw new AppError("Doctor not found", 404);
  return profile;
}

// ── GET /api/doctors/:id/availability/dates ───────────────────────────────────

async function getDoctorAvailableDates(doctorProfileId) {
  const Appointment = require("../models/Appointment");
  await require("./paymentService").expireUnpaidAppointments({ doctorId: doctorProfileId });
  const avail = await DoctorAvailability.findOne({ doctor_id: doctorProfileId });
  if (!avail) return { dates: [] };

  const todayStr  = todayCalendarDate();
  const upcoming  = (avail.exceptions || [])
    .filter(ex => ex.available && normalizeCalendarDate(ex.date) && normalizeCalendarDate(ex.date) >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date));

  const results = await Promise.all(
    upcoming.map(async (ex) => {
      const startTime = ex.custom_hours?.start_time || null;
      const endTime   = ex.custom_hours?.end_time   || null;

      if (ex.max_patients) {
        const bookedCount = await Appointment.countDocuments({
          doctor_id: doctorProfileId,
          "requested_slot.date": ex.date,
          status: { $in: ["confirmed", "pending_admin_review"] },
        });
        const spotsLeft = ex.max_patients - bookedCount;
        return {
          date: ex.date, capacity_mode: true, start_time: startTime, end_time: endTime,
          max_patients: ex.max_patients, spots_left: Math.max(spotsLeft, 0), full: spotsLeft <= 0,
        };
      }

      return { date: ex.date, capacity_mode: false, start_time: startTime, end_time: endTime, full: false };
    })
  );

  return { dates: results };
}

// ── GET /api/doctors/:id/availability ────────────────────────────────────────

async function getDoctorAvailability(doctorProfileId, queryDate) {
  const Appointment = require("../models/Appointment");
  await require("./paymentService").expireUnpaidAppointments({ doctorId: doctorProfileId });
  const avail = await DoctorAvailability.findOne({ doctor_id: doctorProfileId });
  if (!avail) throw new AppError("No availability record found", 404);

  if (!queryDate) {
    return {
      weekly_schedule:       avail.weekly_schedule,
      slot_duration_minutes: avail.slot_duration_minutes,
      exceptions:            avail.exceptions,
    };
  }

  const requestedDate = normalizeCalendarDate(queryDate);
  if (!requestedDate) throw new AppError("Invalid date format. Expected YYYY-MM-DD", 400);

  const exception = (avail.exceptions || []).find(
    ex => ex.date && normalizeCalendarDate(ex.date) === requestedDate
  );

  if (exception && !exception.available)
    return { date: requestedDate, slots: [], reason: "Doctor unavailable on this date" };

  // Capacity mode
  if (exception?.max_patients && exception.custom_hours) {
    const bookedCount = await Appointment.countDocuments({
      doctor_id: doctorProfileId,
      "requested_slot.date": requestedDate,
      status: { $in: ["confirmed", "pending_admin_review"] },
    });
    const spotsLeft = exception.max_patients - bookedCount;
    if (spotsLeft <= 0)
      return { date: requestedDate, slots: [], full: true, reason: "This day is fully booked — please choose another date" };
    return {
      date: requestedDate,
      slots: [{ start_time: exception.custom_hours.start_time, end_time: exception.custom_hours.end_time }],
      capacity_mode: true, spots_left: spotsLeft, max_patients: exception.max_patients,
    };
  }

  const schedule = exception?.custom_hours
    ? [{ start_time: exception.custom_hours.start_time, end_time: exception.custom_hours.end_time }]
    : [];

  if (!schedule.length)
    return { date: requestedDate, slots: [], reason: "Not a working day" };

  const dur = Number(avail.slot_duration_minutes);
  if (!dur || dur <= 0) throw new AppError("Invalid slot duration configured for doctor", 500);

  const allSlots = [];
  for (const window of schedule) {
    if (!window.start_time || !window.end_time) continue;
    const [sh, sm] = window.start_time.split(":").map(Number);
    const [eh, em] = window.end_time.split(":").map(Number);
    let cur        = sh * 60 + sm;
    const end      = eh * 60 + em;
    while (cur + dur <= end) {
      allSlots.push({
        start_time: `${String(Math.floor(cur / 60)).padStart(2, "0")}:${String(cur % 60).padStart(2, "0")}`,
        end_time:   `${String(Math.floor((cur + dur) / 60)).padStart(2, "0")}:${String((cur + dur) % 60).padStart(2, "0")}`,
      });
      cur += dur;
    }
  }

  const booked = await Appointment.find({
    doctor_id: doctorProfileId,
    "requested_slot.date": requestedDate,
    status: { $in: ["confirmed", "pending_admin_review"] },
  });
  const bookedTimes = new Set(booked.map(a => a.requested_slot?.start_time).filter(Boolean));
  const openSlots   = allSlots.filter(s => !bookedTimes.has(s.start_time));

  return { date: requestedDate, slots: openSlots, slot_duration_minutes: dur };
}

// ── PATCH /api/doctors/me/availability ────────────────────────────────────────

async function updateMyAvailability(userId, body) {
  const profile = await DoctorProfile.findOne({ user_id: userId });
  if (!profile) throw new AppError("Doctor profile not found", 404);

  const { slot_duration_minutes, exceptions } = body;
  const update = {};

  if (slot_duration_minutes !== undefined && slot_duration_minutes !== null) {
    const duration = Number(slot_duration_minutes);
    if (!Number.isFinite(duration) || duration <= 0)
      throw new AppError("slot_duration_minutes must be a positive number", 400);
    update.slot_duration_minutes = duration;
  }

  if (Array.isArray(exceptions)) {
    const normalizedExceptions = [];
    for (const exception of exceptions) {
      const date = normalizeCalendarDate(exception.date);
      if (!date) throw new AppError("Invalid exception date. Expected YYYY-MM-DD", 400);

      let maxPatients = null;
      if (exception.max_patients !== undefined && exception.max_patients !== null && exception.max_patients !== "") {
        const n = Number(exception.max_patients);
        if (!Number.isFinite(n) || n < 1) throw new AppError("max_patients must be a positive number", 400);
        if (!exception.custom_hours) throw new AppError("max_patients requires custom_hours (a start/end time window) to also be set", 400);
        maxPatients = n;
      }

      normalizedExceptions.push({
        date,
        available:    Boolean(exception.available),
        custom_hours: exception.custom_hours
          ? { start_time: exception.custom_hours.start_time, end_time: exception.custom_hours.end_time }
          : null,
        max_patients: maxPatients,
      });
    }
    update.exceptions      = normalizedExceptions;
    update.weekly_schedule = [];
  }

  return DoctorAvailability.findOneAndUpdate(
    { doctor_id: profile._id },
    { $set: update },
    { new: true, upsert: true, runValidators: true }
  );
}

// ── GET /api/admin/doctors ────────────────────────────────────────────────────

async function adminListDoctors({ status, page = 1, limit = 50 } = {}) {
  const filter = status ? { status } : {};
  const skip   = (Number(page) - 1) * Number(limit);
  const total  = await DoctorProfile.countDocuments(filter);
  const docs   = await DoctorProfile.find(filter)
    .populate("user_id", "name")
    .sort({ created_at: -1 })
    .skip(skip)
    .limit(Number(limit));
  return { total, page: Number(page), results: docs };
}

// ── PATCH /api/admin/doctors/:id/verify ──────────────────────────────────────

async function adminVerifyDoctor(id, { decision, rejection_reason }, verifiedById) {
  if (!["approve", "reject"].includes(decision))
    throw new AppError("decision must be 'approve' or 'reject'", 400);

  const profile = await DoctorProfile.findById(id);
  if (!profile) throw new AppError("Doctor profile not found", 404);
  if (profile.status !== "pending") throw new AppError(`Doctor is already ${profile.status}`, 409);

  const doctorUser = await User.findById(profile.user_id).select("email name");

  if (decision === "approve") {
    // Approval doesn't verify the email; the doctor must still click the verification link.
    await User.findByIdAndUpdate(profile.user_id, { is_verified: true });
    profile.status      = "verified";
    profile.verified_by = verifiedById;
    profile.verified_at = new Date();

    // Notify doctor their account is approved
    if (doctorUser?.email) {
      sendDoctorApprovalEmail(doctorUser.email, doctorUser.name || "Doctor").catch((err) =>
        console.error("[adminVerifyDoctor] approval email failed:", err.message)
      );
    }
  } else {
    if (!rejection_reason?.trim()) throw new AppError("rejection_reason is required when rejecting", 400);
    profile.status           = "rejected";
    profile.rejection_reason = rejection_reason.trim();

    // Notify doctor their account was rejected with reason
    if (doctorUser?.email) {
      sendDoctorRejectionEmail(doctorUser.email, doctorUser.name || "Doctor", rejection_reason.trim()).catch((err) =>
        console.error("[adminVerifyDoctor] rejection email failed:", err.message)
      );
    }
  }

  await profile.save();
  return { message: `Doctor ${decision === "approve" ? "approved" : "rejected"}`, profile };
}

// ── GET /api/doctors/:id/dashboard-summary ────────────────────────────────────

async function getDashboardSummary(profileId, requestingUser) {
  const Appointment             = require("../models/Appointment");
  const PatientDoctorAssignment = require("../models/PatientDoctorAssignment");

  const profile = await DoctorProfile.findById(profileId).select("_id");
  if (!profile) throw new AppError("Doctor not found", 404);

  if (requestingUser.role === "doctor") {
    const myProfile = await DoctorProfile.findOne({ user_id: requestingUser._id }).select("_id");
    if (!myProfile || myProfile._id.toString() !== profileId)
      throw new AppError("Access denied", 403);
  }

  const [totalPatients, ongoing, pendingNew, completed] = await Promise.all([
    PatientDoctorAssignment.countDocuments({ doctor_id: profile._id, status: "active" }),
    Appointment.countDocuments({ doctor_id: profile._id, status: "confirmed" }),
    Appointment.countDocuments({ doctor_id: profile._id, status: "confirmed", doctor_viewed: { $ne: true } }),
    Appointment.countDocuments({ doctor_id: profile._id, status: "completed" }),
  ]);

  return { total_patients: totalPatients, ongoing, pending_new: pendingNew, completed };
}

// ── POST /api/doctors/resend-verification ────────────────────────────────────

// Same generic response as POST /api/auth/resend-verification.
async function resendDoctorVerificationEmail(email) {
  return require("./authService").resendVerification(email);
}

// ── PUT / DELETE /api/doctors/me/photo ───────────────────────────────────────

async function updateMyPhoto(userId, { image_base64 } = {}) {
  const profile = await DoctorProfile.findOne({ user_id: userId }).select("_id profile_photo_url");
  if (!profile) throw new AppError("Doctor profile not found", 404);
  const ref = await uploadProfilePhoto(image_base64, {
    folder:   `doctors/${profile._id}/photo`,
    previous: profile.profile_photo_url,
  });
  await DoctorProfile.updateOne({ _id: profile._id }, { $set: { profile_photo_url: ref } });
  return { profile_photo_url: ref };
}
async function removeMyPhoto(userId) {
  const profile = await DoctorProfile.findOneAndUpdate(
    { user_id: userId }, { $set: { profile_photo_url: "" } }
  ).select("_id profile_photo_url");
  if (!profile) throw new AppError("Doctor profile not found", 404);
  await storage.deleteObject(profile.profile_photo_url);
  return { profile_photo_url: "" };
}

module.exports = {
  registerDoctor,
  searchDoctors,
  getMyProfile,
  updateMyProfile,
  updateMyPhoto,
  removeMyPhoto,
  getDoctorById,
  getDoctorAvailableDates,
  getDoctorAvailability,
  updateMyAvailability,
  adminListDoctors,
  adminVerifyDoctor,
  getDashboardSummary,
  resendDoctorVerificationEmail,
};
