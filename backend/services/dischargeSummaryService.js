// =============================================================================
// Backend/services/dischargeSummaryService.js
//
// Generates and stores a clinical discharge summary when a doctor completes
// an appointment.  All public functions are non-throwing — errors are logged
// and swallowed so callers can fire-and-forget safely.
// =============================================================================

const axios          = require("axios");
const DischargeSummary = require("../models/DischargeSummary");
const Prescription   = require("../models/Prescription");
const Report         = require("../models/Report");
const Appointment    = require("../models/Appointment");
const Session        = require("../models/Session");

const AI_URL = process.env.AI_SERVICE_URL;
const AI_KEY = process.env.AI_SERVICE_KEY;

function _aiHeaders() {
  const h = { "Content-Type": "application/json" };
  if (AI_KEY) h["X-AI-Service-Key"] = AI_KEY;
  return h;
}

// ── generateAndSave ───────────────────────────────────────────────────────────
// Called fire-and-forget after an appointment is marked complete.
// Never throws — all errors are logged internally.

async function generateAndSave(appointmentId) {
  try {
    const appt = await Appointment.findById(appointmentId)
      .select("patient_id doctor_id session_id feedback")
      .lean();
    if (!appt) {
      console.error(`[discharge] appointment ${appointmentId} not found`);
      return;
    }

    // ── 1. Latest active prescription ────────────────────────────────────────
    const rx = await Prescription.findOne(
      { appointment_id: appointmentId, status: "active" }
    ).sort({ version: -1 }).lean();

    // ── 2. Patient complaint summary + session name from the linked report ────
    let complaintSummary = "";
    let sessionName      = "";

    if (appt.session_id) {
      const [report, session] = await Promise.all([
        Report.findOne({ session_id: appt.session_id })
          .select("doctor_report.patientComplaintSummary")
          .lean(),
        Session.findById(appt.session_id).select("session_name").lean(),
      ]);
      complaintSummary = report?.doctor_report?.patientComplaintSummary || "";
      sessionName      = session?.session_name || "";
    }

    if (!complaintSummary) {
      console.warn(
        `[discharge] no patientComplaintSummary for appointment ${appointmentId} — skipping generation`
      );
      return;
    }

    // ── 3. Call AI service ────────────────────────────────────────────────────
    let summary = "";
    const payload = {
      session_name:              sessionName,
      patient_complaint_summary: complaintSummary,
      prescription_items:        rx?.items || [],
      doctor_feedback:           appt.feedback || null,
    };

    try {
      const resp = await axios.post(
        `${AI_URL}/discharge/generate`,
        payload,
        { headers: _aiHeaders(), timeout: 30_000 }
      );
      summary = resp.data?.summary || "";
    } catch (aiErr) {
      // Build a minimal fallback summary without the LLM
      console.error(
        `[discharge] AI call failed for appointment ${appointmentId}:`,
        aiErr.message
      );
      summary = `Patient presented with: ${complaintSummary.slice(0, 300)}`;
      if (rx?.items?.length) {
        const drugs = rx.items.map((i) => i.medicine).filter(Boolean).join(", ");
        summary += ` Prescribed: ${drugs}.`;
      }
    }

    // ── 4. Persist ────────────────────────────────────────────────────────────
    await DischargeSummary.create({
      appointment_id: appointmentId,
      session_id:     appt.session_id || null,
      patient_id:     appt.patient_id,
      doctor_id:      appt.doctor_id,
      summary,
      source_snapshot: {
        session_name:              sessionName,
        patient_complaint_summary: complaintSummary,
        prescription_items:        rx?.items || [],
        doctor_feedback:           appt.feedback || null,
      },
    });

    console.log(`[discharge] summary saved for appointment ${appointmentId}`);
  } catch (err) {
    console.error(
      `[discharge] generateAndSave failed for ${appointmentId}:`,
      err.message
    );
  }
}

// ── getPatientHistory ─────────────────────────────────────────────────────────
// Returns up to `limit` discharge summaries for a patient, oldest-first.
// Returns [] on any error.

async function getPatientHistory(patientId, limit = 5) {
  try {
    const docs = await DischargeSummary.find({ patient_id: patientId, is_deleted: false })
      .sort({ generated_at: -1 })
      .limit(limit)
      .select("summary generated_at source_snapshot.session_name appointment_id")
      .lean();
    return docs.reverse(); // oldest-first so the LLM sees chronological context
  } catch (err) {
    console.error(
      `[discharge] getPatientHistory failed for patient ${patientId}:`,
      err.message
    );
    return [];
  }
}

// ── getForAppointment ─────────────────────────────────────────────────────────
// Returns the discharge summary document for a single appointment, or null.

async function getForAppointment(appointmentId) {
  try {
    return await DischargeSummary.findOne(
      { appointment_id: appointmentId, is_deleted: false }
    )
      .select("summary generated_at source_snapshot.session_name")
      .lean();
  } catch (err) {
    console.error(
      `[discharge] getForAppointment failed for ${appointmentId}:`,
      err.message
    );
    return null;
  }
}

module.exports = { generateAndSave, getPatientHistory, getForAppointment };
