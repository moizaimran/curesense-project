// =============================================================================
// Backend/services/dischargeSummaryService.js
//
// Generates and stores a clinical discharge summary when a doctor completes
// an appointment.  All public functions are non-throwing — errors are logged
// and swallowed so callers can fire-and-forget safely.
// =============================================================================

const { OpenAI }     = require("openai");
const DischargeSummary = require("../models/DischargeSummary");
const Prescription   = require("../models/Prescription");
const Report         = require("../models/Report");
const Appointment    = require("../models/Appointment");
const Session        = require("../models/Session");

const DISCHARGE_SYSTEM_PROMPT =
  "You receive information about a completed patient consultation and produce " +
  "a short clinical discharge summary.\n\n" +
  "Write 2–4 sentences covering:\n" +
  "  1. Chief complaint / reason for visit (from patientComplaintSummary).\n" +
  "  2. Treatment given: medications prescribed (from prescriptionItems) — " +
  "     if none, state 'No medications prescribed.'\n" +
  "  3. Any relevant doctor notes, recommendations or follow-up instructions " +
  "     (from doctorFeedback) — omit this sentence if no feedback was provided.\n\n" +
  "Rules:\n" +
  "  - Clinical language suitable for a medical record.\n" +
  "  - No diagnosis speculation — only report what is in the inputs.\n" +
  "  - Do not repeat information unnecessarily.\n" +
  "  - Return ONLY a JSON object: {\"summary\": \"<text>\"}";

async function _generateViaOpenAI(payload) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY not set");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  // Remap to camelCase to match the system prompt's field references
  const input = {
    sessionName:             payload.session_name || "Consultation",
    patientComplaintSummary: payload.patient_complaint_summary || "",
    prescriptionItems:       payload.prescription_items || [],
    doctorFeedback:          payload.doctor_feedback || null,
  };
  const resp = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    max_tokens: 400,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: DISCHARGE_SYSTEM_PROMPT },
      { role: "user",   content: JSON.stringify(input) },
    ],
  });
  const parsed = JSON.parse(resp.choices[0].message.content || "{}");
  return parsed.summary || "";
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

    // Fall back to doctor feedback notes when there's no AI-interview complaint summary
    if (!complaintSummary) {
      if (appt.feedback?.notes) {
        complaintSummary = appt.feedback.notes;
        console.warn(`[discharge] no patientComplaintSummary for ${appointmentId} — using feedback notes as complaint`);
      } else {
        console.warn(`[discharge] no complaint or feedback for ${appointmentId} — skipping generation`);
        return;
      }
    }

    // ── 3. Generate discharge summary via OpenAI ──────────────────────────────
    let summary = "";
    const payload = {
      session_name:              sessionName,
      patient_complaint_summary: complaintSummary,
      prescription_items:        rx?.items || [],
      doctor_feedback:           appt.feedback || null,
    };

    try {
      summary = await _generateViaOpenAI(payload);
      console.log(`[discharge] OpenAI summary generated for ${appointmentId}`);
    } catch (oaiErr) {
      console.error(`[discharge] OpenAI call failed for ${appointmentId}: ${oaiErr.message}`);
      // last-resort template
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
