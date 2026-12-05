// =============================================================================
// Backend/services/reportHistoryService.js — patient "Health Reports" history
//
// GET /api/sessions/patient/:patientId/history
//
// One row per consultation (Session), joined with its Report (if generated),
// the latest Appointment booked from that report, and any scans attached to
// the report. Filtering, sorting and pagination happen here so the app only
// receives one page. Everything is scoped to a single patient (indexed on
// patient_id), so the per-request working set is small.
//
// No new fields: every filter maps onto data that's already stored —
//   status            Session.status (+ appointment state for "awaiting doctor")
//   dates / times     Session.started_at / Session.completed_at (Asia/Karachi)
//   body part/symptom Report.entities (category "body part" / "symptom")
//   condition         Report.interpreted_diagnoses (likely/possible only)
//   specialty         Report.patient_summary.referralSpecialty
//   consult type      voice turns in Session.transcript; scans on the report
//   appointment       Appointment.report_id (+ doctor name/specialty)
//
// Patients only ever receive patient-safe fields — never the raw clinical
// entity list, ranking or doctor report. Body parts / symptoms are only used
// server-side (filter + search) and are not sent back.
// =============================================================================
const { AppError }      = require("../utils/errors");
const { canAccessPatient } = require("../middleware/auth");
const Session       = require("../models/Session");
const Report        = require("../models/Report");
const Appointment   = require("../models/Appointment");
const ImageUpload   = require("../models/ImageUpload");
require("../models/DoctorProfile"); // populated via Appointment.doctor_id
require("../models/User");          // populated via DoctorProfile.user_id

const TIMEZONE = process.env.STATS_TIMEZONE || "Asia/Karachi";

// ── Time helpers (all calendar math in the clinic timezone) ──────────────────

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// → { date: "YYYY-MM-DD", minutes: minutes since local midnight }
function localParts(d) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function dow(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

const isYmd = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

// Inclusive [from, to] local-date window for a preset (or custom range)
function dateWindow(range, from, to, today) {
  switch (range) {
    case undefined: case "": case "any": return null;
    case "today":       return [today, today];
    case "yesterday":   { const y = addDays(today, -1); return [y, y]; }
    case "last_7_days": return [addDays(today, -6), today];
    case "last_30_days":return [addDays(today, -29), today];
    case "this_week":   return [addDays(today, -((dow(today) + 6) % 7)), today]; // weeks start Monday
    case "this_month":  return [`${today.slice(0, 7)}-01`, today];
    case "previous_month": {
      const first = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(first, -1);
      return [`${lastPrev.slice(0, 7)}-01`, lastPrev];
    }
    case "custom": {
      if (from && !isYmd(from)) throw new AppError("from must be a date (YYYY-MM-DD)", 400);
      if (to && !isYmd(to)) throw new AppError("to must be a date (YYYY-MM-DD)", 400);
      if (!from && !to) return null;
      if (from && to && from > to) throw new AppError("from must be on or before to", 400);
      return [from || "0000-01-01", to || "9999-12-31"];
    }
    default: throw new AppError(`Unknown date range: ${range}`, 400);
  }
}

const TIME_SLOTS = {
  morning:   [6 * 60, 12 * 60],   // 06:00–12:00
  afternoon: [12 * 60, 17 * 60],  // 12:00–17:00
  evening:   [17 * 60, 21 * 60],  // 17:00–21:00
  night:     [21 * 60, 6 * 60],   // 21:00–06:00 (wraps midnight)
};

function parseHm(s, name) {
  if (!/^\d{2}:\d{2}$/.test(s || "")) throw new AppError(`${name} must be HH:MM`, 400);
  const [h, m] = s.split(":").map(Number);
  if (h > 23 || m > 59) throw new AppError(`${name} must be a valid time`, 400);
  return h * 60 + m;
}

// [start, end) in minutes; wraps past midnight when start > end
function timeWindow(slot, timeFrom, timeTo) {
  if (!slot || slot === "any") return null;
  if (slot === "custom") return [parseHm(timeFrom, "time_from"), parseHm(timeTo, "time_to")];
  if (!TIME_SLOTS[slot]) throw new AppError(`Unknown time slot: ${slot}`, 400);
  return TIME_SLOTS[slot];
}

function inTimeWindow(minutes, [start, end]) {
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

// ── Row building ─────────────────────────────────────────────────────────────

const ACTIVE_APPT = ["pending_admin_review", "confirmed"];
const CANCELLED_APPT = ["cancelled", "rejected", "no_show"];

const lc = (s) => String(s || "").trim().toLowerCase();
const uniq = (arr) => [...new Map(arr.filter(Boolean).map((v) => [lc(v), v.trim()])).values()];

function entityKeywords(report, category) {
  return uniq((report?.entities || []).filter((e) => e.category === category).map((e) => e.keyword));
}

function tabFor(row) {
  if (row.status === "in_progress") return "in_progress";
  if (row.status === "completed")   return "completed";
  if (row.status === "abandoned")   return "expired";
  return "failed";
}

async function loadRows(patientId) {
  // A session is created when the patient taps "Start"; until they answer the
  // first question it's empty, so it isn't listed (or counted) as a consultation.
  // The Consult tab still resumes it.
  const sessions = await Session.find({
    patient_id: patientId,
    is_deleted: { $ne: true },
    $or: [{ turn_count: { $gt: 0 } }, { status: "completed" }],
  })
    .select("status session_name turn_count started_at completed_at last_activity_at transcript.voice_message_url")
    .lean();
  if (!sessions.length) return [];

  const reports = await Report.find({ patient_id: patientId, is_deleted: { $ne: true } })
    .select("session_id appointment_id generated_at entities interpreted_diagnoses patient_summary.referralSpecialty emergency_warning.triggered")
    .lean();
  const reportBySession = new Map(reports.map((r) => [String(r.session_id), r]));
  const reportIds = reports.map((r) => r._id);

  const [appointments, scans] = await Promise.all([
    Appointment.find({ report_id: { $in: reportIds } })
      .select("report_id status requested_slot created_at doctor_id")
      .populate({ path: "doctor_id", select: "specialty user_id", populate: { path: "user_id", select: "name" } })
      .sort({ created_at: -1 })
      .lean(),
    ImageUpload.aggregate([
      { $match: { report_id: { $in: reportIds }, deleted_at: null } },
      { $group: { _id: "$report_id", n: { $sum: 1 } } },
    ]),
  ]);
  const apptByReport = new Map();
  for (const a of appointments) if (!apptByReport.has(String(a.report_id))) apptByReport.set(String(a.report_id), a); // latest
  const scansByReport = new Map(scans.map((s) => [String(s._id), s.n]));

  return sessions.map((s) => {
    const report = reportBySession.get(String(s._id)) || null;
    const appt = report ? apptByReport.get(String(report._id)) : null;
    const hasVoice = (s.transcript || []).some((t) => t.voice_message_url);
    const hasScan = report ? (scansByReport.get(String(report._id)) || 0) > 0 : false;
    const doctorName = appt?.doctor_id?.user_id?.name || "";

    return {
      _id: s._id,
      status: s.status,
      session_name: s.session_name || "",
      turn_count: s.turn_count || 0,
      started_at: s.started_at,
      completed_at: s.completed_at,
      last_activity_at: s.last_activity_at,
      consultation_type: hasVoice && hasScan ? "combined" : hasScan ? "image" : hasVoice ? "voice" : "text",
      report: report && {
        _id: report._id,
        appointment_id: report.appointment_id || null,
        generated_at: report.generated_at,
        referral_specialty: report.patient_summary?.referralSpecialty || "",
        conditions: uniq((report.interpreted_diagnoses || [])
          .filter((d) => d.plausibility !== "unlikely").map((d) => d.disease)),
        emergency: Boolean(report.emergency_warning?.triggered),
      },
      appointment: appt && {
        _id: appt._id,
        status: appt.status,
        date: appt.requested_slot?.date || null,
        doctor_name: doctorName,
        doctor_specialty: appt.doctor_id?.specialty || "",
      },
      // used for filtering/search only; sent to the client as option lists
      _body_parts: entityKeywords(report, "body part"),
      _symptoms: entityKeywords(report, "symptom"),
    };
  });
}

function appointmentState(row) {
  const st = row.appointment?.status;
  if (!st) return "none";
  if (ACTIVE_APPT.includes(st)) return "active";
  if (st === "completed") return "completed";
  if (CANCELLED_APPT.includes(st)) return "cancelled";
  return "other";
}

// ── Filtering ────────────────────────────────────────────────────────────────

const SORTS = {
  newest:            (a, b) => new Date(b.started_at) - new Date(a.started_at),
  oldest:            (a, b) => new Date(a.started_at) - new Date(b.started_at),
  recently_completed:(a, b) => (b.completed_at ? new Date(b.completed_at) : 0) - (a.completed_at ? new Date(a.completed_at) : 0)
                               || new Date(b.started_at) - new Date(a.started_at),
  recently_updated:  (a, b) => new Date(b.last_activity_at || b.started_at) - new Date(a.last_activity_at || a.started_at),
};

const TABS = ["all", "in_progress", "completed", "ended", "awaiting_doctor", "expired", "failed"];
const CONSULT_TYPES = ["text", "voice", "image", "combined"];
const APPT_FILTERS = ["has", "not_booked", "booked", "awaiting_approval", "with_doctor", "completed", "cancelled", "none"];

const hasCI = (list, value) => list.some((x) => lc(x) === lc(value));

// Everything except the status tab (so tab counts reflect the other filters)
function matchesNonStatus(row, f, today) {
  const dw = dateWindow(f.range, f.from, f.to, today);
  if (dw) {
    const at = f.date_field === "completed" ? row.completed_at : row.started_at;
    if (!at) return false;
    const day = localParts(at).date;
    if (day < dw[0] || day > dw[1]) return false;
  }

  const tw = timeWindow(f.time_slot, f.time_from, f.time_to);
  if (tw && !inTimeWindow(localParts(row.started_at).minutes, tw)) return false;

  if (f.body_part && !hasCI(row._body_parts, f.body_part)) return false;
  if (f.symptom && !hasCI(row._symptoms, f.symptom)) return false;
  if (f.condition && !hasCI(row.report?.conditions || [], f.condition)) return false;
  if (f.specialty && lc(row.report?.referral_specialty) !== lc(f.specialty)) return false;
  if (f.consult_type && row.consultation_type !== f.consult_type) return false;

  if (f.referral === "referred" && !row.report?.referral_specialty) return false;
  if (f.referral === "not_referred" && (!row.report || row.report.referral_specialty)) return false;

  if (f.appointment) {
    const st = row.appointment?.status;
    const ok = {
      has:               ACTIVE_APPT.includes(st) || st === "completed",   // patient-facing "Appointment booked"
      not_booked:        !st || CANCELLED_APPT.includes(st),              // never booked, or booking cancelled
      booked:            ACTIVE_APPT.includes(st),
      awaiting_approval: st === "pending_admin_review",
      with_doctor:       st === "confirmed",
      completed:         st === "completed",
      cancelled:         CANCELLED_APPT.includes(st),
      none:              !st,
    }[f.appointment];
    if (!ok) return false;
  }
  if (f.doctor_specialty && lc(row.appointment?.doctor_specialty) !== lc(f.doctor_specialty)) return false;

  if (f.q) {
    const q = lc(f.q);
    const haystack = [
      row.session_name, row.report?.referral_specialty, row.appointment?.doctor_name, row.appointment?.doctor_specialty,
      ...(row.report?.conditions || []), ...row._body_parts, ...row._symptoms,
    ].map(lc);
    if (!haystack.some((h) => h.includes(q))) return false;
  }
  return true;
}

function matchesTab(row, tab) {
  if (!tab || tab === "all") return true;
  if (tab === "awaiting_doctor") return appointmentState(row) === "active";
  if (tab === "ended") return ["expired", "failed"].includes(tabFor(row));
  return tabFor(row) === tab;
}

function validate(f) {
  if (f.tab && !TABS.includes(f.tab)) throw new AppError(`Unknown status: ${f.tab}`, 400);
  if (f.sort && !SORTS[f.sort]) throw new AppError(`Unknown sort: ${f.sort}`, 400);
  if (f.date_field && !["started", "completed"].includes(f.date_field)) throw new AppError("date_field must be started or completed", 400);
  if (f.consult_type && !CONSULT_TYPES.includes(f.consult_type)) throw new AppError(`Unknown consultation type: ${f.consult_type}`, 400);
  if (f.referral && !["referred", "not_referred"].includes(f.referral)) throw new AppError("referral must be referred or not_referred", 400);
  if (f.appointment && !APPT_FILTERS.includes(f.appointment)) throw new AppError(`Unknown appointment filter: ${f.appointment}`, 400);
  if (f.q && String(f.q).length > 100) throw new AppError("search is too long", 400);
}

function optionsFrom(rows) {
  const collect = (fn) => uniq(rows.flatMap(fn)).sort((a, b) => a.localeCompare(b));
  const present = (vals) => vals.filter((v) => rows.some((r) => r.consultation_type === v));
  return {
    conditions:        collect((r) => r.report?.conditions || []),
    specialties:       collect((r) => (r.report?.referral_specialty ? [r.report.referral_specialty] : [])),
    doctor_specialties:collect((r) => (r.appointment?.doctor_specialty ? [r.appointment.doctor_specialty] : [])),
    consultation_types: present(CONSULT_TYPES),
    has_appointments:  rows.some((r) => r.appointment),
  };
}

async function patientHistory(patientId, user, query = {}, { today } = {}) {
  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);

  const f = {
    tab: query.status || "all",
    range: query.range, from: query.from, to: query.to, date_field: query.date_field || "started",
    time_slot: query.time_slot, time_from: query.time_from, time_to: query.time_to,
    body_part: query.body_part, symptom: query.symptom, condition: query.condition, specialty: query.specialty,
    consult_type: query.consult_type, referral: query.referral, appointment: query.appointment,
    doctor_specialty: query.doctor_specialty, q: (query.q || "").trim(), sort: query.sort || "newest",
  };
  validate(f);

  const now = today || localParts(new Date()).date;
  const rows = await loadRows(patientId);
  const base = rows.filter((r) => matchesNonStatus(r, f, now));

  const counts = Object.fromEntries(TABS.map((t) => [t, base.filter((r) => matchesTab(r, t)).length]));
  const filtered = base.filter((r) => matchesTab(r, f.tab)).sort(SORTS[f.sort]);

  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 100);
  const page = Math.max(Number(query.page) || 1, 1);
  // eslint-disable-next-line no-unused-vars
  const results = filtered.slice((page - 1) * limit, page * limit).map(({ _body_parts, _symptoms, ...r }) => r);

  return {
    timezone: TIMEZONE,
    total: filtered.length,
    page,
    limit,
    counts,
    total_all: rows.length,
    options: optionsFrom(rows),
    results,
  };
}

module.exports = { patientHistory, _internal: { dateWindow, timeWindow, inTimeWindow, localParts } };
