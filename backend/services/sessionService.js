const axios            = require("axios");
const storage          = require("./storageService");
const { AppError }     = require("../utils/errors");
const { canAccessPatient } = require("../middleware/auth");
const { canSeeSession, sessionListFilter } = require("./reportAccessService");
const Session          = require("../models/Session");
const Report           = require("../models/Report");
const Patient          = require("../models/Patient");
const { SPECIALTIES }  = require("../constants/specialties");
const { OpenAI, toFile } = require("openai");
const { runInterviewTurn, runCheckpoint } = require("./interviewService");
const { generatePatientHistorySummary } = require("./patientHistoryService");

const ABANDONED_AFTER_HOURS = 48;

// One automatic retry on network-level failures (Ngrok hiccups).
// Does NOT retry HTTP errors from Flask — those are logic errors, not transient.
// Does NOT retry timeouts either — Flask may still be working, and a retry would run the whole job again.
function _aiHeaders() {
  const h = { "Content-Type": "application/json" };
  if (process.env.AI_SERVICE_KEY) h["X-AI-Service-Key"] = process.env.AI_SERVICE_KEY;
  return h;
}

async function callAI(url, payload, timeout) {
  const headers = _aiHeaders();
  try {
    return await axios.post(url, payload, { timeout, headers });
  } catch (err) {
    if (err.response) throw err;
    if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") throw err;
    await new Promise(r => setTimeout(r, 2000));
    return await axios.post(url, payload, { timeout, headers });
  }
}

// Voice recordings live under the session's own folder; a turn may only point
// at a recording that /transcribe stored for this same session.
function voiceFolder(sessionId) {
  return `sessions/${sessionId}/voice/`;
}

const AUDIO_TYPES = new Set(["audio/mp4", "audio/mpeg", "audio/webm", "audio/wav", "audio/ogg", "audio/aac"]);

// ── Background: abandon idle sessions ─────────────────────────────────────────
// Marks every in-progress session with no activity for ABANDONED_AFTER_HOURS as
// abandoned. Run periodically by server.js. Returns the number of sessions updated.

async function abandonInactiveSessions(now = new Date()) {
  const cutoff = new Date(now.getTime() - ABANDONED_AFTER_HOURS * 36e5);
  const res = await Session.updateMany(
    { status: "in_progress", last_activity_at: { $lt: cutoff } },
    { $set: { status: "abandoned" } }
  );
  return res.modifiedCount;
}

// ── POST /api/sessions ────────────────────────────────────────────────────────

async function createSession(user) {
  const patient_id = user.patient_id;
  if (!patient_id) throw new AppError("No patient profile linked to this account", 400);
  return Session.create({ patient_id });
}

// ── POST /api/sessions/:id/turn ───────────────────────────────────────────────
// Returns response data on success.
// Throws AppError for guard failures, re-throws axios errors for AI failures,
// re-throws unexpected errors — all handled in the controller's try/catch.

async function processTurn(sessionId, body, user) {
  const session = await Session.findById(sessionId);
  if (!session) throw new AppError("Session not found", 404);

  if (session.patient_id.toString() !== user.patient_id?.toString())
    throw new AppError("Access denied", 403);

  if (["completed", "failed"].includes(session.status))
    throw new AppError("Session has already ended. Start a new session.", 409);
  if (session.status === "abandoned")
    throw new AppError("Session was abandoned due to inactivity. Start a new session.", 409);

  const hoursSinceLast = (Date.now() - session.last_activity_at.getTime()) / 36e5;
  if (hoursSinceLast > ABANDONED_AFTER_HOURS) {
    session.status = "abandoned";
    await session.save();
    const err    = new AppError("Session expired — no activity for over 48 hours. Please start a new session.", 410);
    err.session_id = session._id;
    throw err;
  }

  // Voice answers are transcribed first via /transcribe; the turn always carries text,
  // plus the recording's link when the answer was spoken.
  const { patient_text, voice_message_url: clientVoiceUrl } = body;
  const TEXT_MAX_CHARS = 2000;

  if (!patient_text)
    throw new AppError("patient_text is required", 400);
  if (patient_text.length > TEXT_MAX_CHARS)
    throw new AppError(`patient_text must be ${TEXT_MAX_CHARS} characters or fewer`, 400);
  const voice_message_url = clientVoiceUrl ? storage.refFromClientValue(clientVoiceUrl, voiceFolder(sessionId)) : null;
  if (clientVoiceUrl && !voice_message_url)
    throw new AppError("voice_message_url must be a recording uploaded through /transcribe", 400);

  const history = session.transcript.flatMap((t) => [
    { role: "user",      content: t.patient_corrected },
    { role: "assistant", content: t.assistant_message },
  ]);

  const turnPayload = {
    turn_number: session.turn_count + 1,
    history,
    patient_text,
    // The title comes from the first turn's own LLM call (retried on turn 2 if it came back empty)
    request_session_name: !session.session_name && session.turn_count < 2,
    // Inject checkpoint diseases from turn 5 onwards so Flask can ask differential questions
    ...(session.interview_diseases.length > 0 && { differential_diseases: session.interview_diseases }),
  };

  // Calls OpenAI directly — errors are wrapped with .response so controller returns 502
  const aiData = await runInterviewTurn(turnPayload);
  let { status, message, correctedPatientText, questionType, options, sessionName, off_topic } = aiData;

  if (!session.session_name && sessionName?.trim()) session.session_name = sessionName.trim();

  const isOffTopic = off_topic === true;
  session.transcript.push({
    turn_number:       session.turn_count + 1,
    patient_raw:       patient_text,   // exactly what the patient sent, before AI correction
    patient_corrected: correctedPatientText,
    assistant_message: message,
    voice_message_url,
    question_type:     questionType ?? "text",
    question_options:  options      ?? [],
    off_topic:         isOffTopic,
  });
  if (!isOffTopic) {
    session.turn_count += 1;
  }

  // ── Checkpoint at turn 6 and turn 10 ───────────────────────────────────────
  // Shifted from T4/T8 → T6/T10: early turns are often clarification (body map,
  // ambiguous complaint). By T6 the interview has at least 4 real SOCRATES
  // answers, so the differential has actual clinical data to reason from.
  // On failure: logs the full error clearly and sets session.checkpoint_error
  // so both developers and monitoring can see what went wrong. The interview
  // turn is NOT aborted — the session continues without intermediate ranking.
  if (session.turn_count === 6 || session.turn_count === 10) {
    const checkpointHistory = session.transcript.flatMap((t) => [
      { role: "user",      content: t.patient_corrected },
      { role: "assistant", content: t.assistant_message },
    ]);
    try {
      const checkpointResp = await runCheckpoint({ history: checkpointHistory });
      const diseases = checkpointResp.diseases ?? [];
      console.log(`[checkpoint] turn ${session.turn_count}: ${diseases.length} disease(s) identified`);
      if (diseases.length > 0) {
        session.interview_diseases = diseases;
      }
    } catch (err) {
      const detail = err.response
        ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`
        : (err.message || "unknown error");
      console.error(`[checkpoint] FAILED at turn ${session.turn_count} — interview continues without differential ranking`);
      console.error(`[checkpoint] Error detail: ${detail}`);
      session.checkpoint_error = `turn_${session.turn_count}:${detail}`;
    }
  }

  // Second line of defence: runInterviewTurn already enforces this, but guard here too
  // so no caller can bypass it.
  if (status === "complete" && session.turn_count < 10) {
    status = "continue";
  }

  if (status === "complete") {
    const fullTranscript = session.transcript
      .flatMap((t) => [`Patient: ${t.patient_corrected}`, `Doctor: ${t.assistant_message}`])
      .join("\n");

    // Saved profile history — the AI treats it like information the patient reported
    let profile = { medications: [], allergies: [], conditions: [] };
    try {
      const patient = await Patient.findById(session.patient_id)
        .select("current_medications allergies medical_conditions").lean();
      if (patient) {
        profile = {
          medications: patient.current_medications || [],
          allergies:   patient.allergies           || [],
          conditions:  patient.medical_conditions  || [],
        };
      }
    } catch (_) { /* non-critical */ }

    // Fetch the last 5 discharge summaries for this patient to give the LLM
    // historical context (non-critical — always falls back to empty list).
    let prior_discharge_summaries = [];
    try {
      const { getPatientHistory } = require("./dischargeSummaryService");
      const history = await getPatientHistory(session.patient_id, 5);
      prior_discharge_summaries = history.map((d) => d.summary).filter(Boolean);
    } catch (_) { /* non-critical: proceed without history */ }

    let result;
    let report;
    try {
      // Run EC2 finalize and patient history summary concurrently — they are fully independent.
      // prior_discharge_summaries is handled here in Express; EC2 no longer receives it.
      const [finalizeResp, patientHistorySummary] = await Promise.all([
        callAI(
          `${process.env.AI_SERVICE_URL}/pipeline/finalize`,
          {
            full_transcript_text:  fullTranscript,
            profile_medications:   profile.medications,
            profile_allergies:     profile.allergies,
            profile_conditions:    profile.conditions,
            specialties:           SPECIALTIES,
            interview_diseases:    session.interview_diseases,
          },
          180_000   // first report after a Kaggle restart has taken ~120 s (model warm-up)
        ),
        generatePatientHistorySummary(prior_discharge_summaries),
      ]);
      result = finalizeResp.data;

      // GLiNER sometimes returns [] for symptom clusters it doesn't recognise
      // (headaches, neurological, psychiatric). Fall back to interpretedDiagnoses
      // mapped to the same {disease, confidence} shape so the report is never blank.
      const interpretedDiagnoses = result.interpretedDiagnoses || [];
      const rankedDiseases =
        result.rankedDiseases?.length > 0
          ? result.rankedDiseases
          : _fallbackRankingFromDiagnoses(interpretedDiagnoses);

      report = await Report.create({
        session_id:             session._id,
        patient_id:             session.patient_id,
        generated_at:           new Date(),
        rag_query:              result.ragQuery         || "",
        diagnostic_query:       result.diagnosticQuery  || "",
        entities:               result.verifiedEntities || [],
        disease_ranking:        rankedDiseases,
        retrieved_chunks:       result.retrievedSources || [],
        openfda_results:        result.medicationInfo   || {},
        doctor_report:          result.doctorReport         || {},
        patient_summary:        result.patientSummary       || {},
        interpreted_diagnoses:  interpretedDiagnoses,
        emergency_warning:      result.emergencyWarning      || {},
        patient_history_summary: patientHistorySummary       || "",
      });
    } catch (err) {
      // Interview finished but no report could be produced — keep the final turn and end the session.
      session.status = "failed";
      await session.save();
      err.sessionFailed = true; // lets the controller tell the client this interview has ended
      throw err;
    }

    session.status       = "completed";
    session.completed_at = new Date();
    await session.save();

    return {
      status: "complete", message, correctedPatientText,
      questionType: questionType ?? "text", options: options ?? [],
      report_id: report._id,
    };
  }

  await session.save();
  return { status, message, correctedPatientText, questionType: questionType ?? "text", options: options ?? [] };
}

// ── POST /api/sessions/:id/transcribe ────────────────────────────────────────

async function transcribeAudio(sessionId, body, user) {
  const session = await Session.findById(sessionId);
  if (!session) throw new AppError("Session not found", 404);

  if (session.patient_id.toString() !== user.patient_id?.toString())
    throw new AppError("Access denied", 403);
  if (["completed", "failed", "abandoned"].includes(session.status))
    throw new AppError("Session has already ended.", 409);

  const { patient_audio_base64, mime_type } = body;
  if (!patient_audio_base64) throw new AppError("patient_audio_base64 is required", 400);

  const mimeType = mime_type || "audio/m4a";
  const buffer   = Buffer.from(patient_audio_base64, "base64");
  const stored   = storage.sniffContentType(buffer);
  if (!AUDIO_TYPES.has(stored)) throw new AppError("Unsupported audio format", 400);

  const [audioRef, transcription] = await Promise.all([
    storage.putObject(voiceFolder(sessionId), buffer, { contentType: stored }),
    (async () => {
      const openai    = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const audioFile = await toFile(buffer, "audio.m4a", { type: mimeType });
      return openai.audio.transcriptions.create({ file: audioFile, model: "whisper-1", language: "en" });
    })(),
  ]);

  return { transcribedText: transcription.text, audioUrl: audioRef };
}

// ── GET /api/sessions/:id ─────────────────────────────────────────────────────

// Doctors only see sessions (transcripts) whose report belongs to one of their
// own approved consultations — see reportAccessService.js.

async function getSession(sessionId, user) {
  const session = await Session.findById(sessionId);
  if (!session || session.is_deleted) throw new AppError("Session not found", 404);
  if (!(await canSeeSession(user, session))) throw new AppError("Access denied", 403);
  return session;
}

// ── GET /api/sessions/patient/:patientId ─────────────────────────────────────

async function getSessionsForPatient(patientId, user) {
  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);
  return Session.find({ patient_id: patientId, is_deleted: { $ne: true }, ...(await sessionListFilter(user, patientId)) })
    .sort({ last_activity_at: -1 });
}

// ── GET /api/sessions/patient/:patientId/latest ───────────────────────────────

async function getLatestSession(patientId, user) {
  if (!(await canAccessPatient(user, patientId))) throw new AppError("Access denied", 403);
  return Session.findOne({ patient_id: patientId, is_deleted: { $ne: true }, ...(await sessionListFilter(user, patientId)) })
    .sort({ started_at: -1 }) ?? null;
}

// ── PATCH /api/sessions/:id/delete ───────────────────────────────────────────

async function softDeleteSession(sessionId, user) {
  const session = await Session.findById(sessionId);
  if (!session || session.is_deleted) throw new AppError("Session not found", 404);
  if (!(await canAccessPatient(user, session.patient_id))) throw new AppError("Access denied", 403);
  session.is_deleted = true;
  await session.save();
  await Report.updateOne({ session_id: session._id }, { is_deleted: true });
  return { message: "Session removed successfully" };
}

// Map interpretedDiagnoses → disease_ranking shape when GLiNER returns nothing.
// Plausibility → confidence: likely=80, possible=55, unlikely=25.
function _fallbackRankingFromDiagnoses(diagnoses) {
  const P = { likely: 80, possible: 55, unlikely: 25 };
  return diagnoses
    .filter((d) => d?.disease)
    .map((d) => ({ disease: d.disease, confidence: P[d.plausibility] ?? 50 }))
    .sort((a, b) => b.confidence - a.confidence);
}

module.exports = {
  abandonInactiveSessions,
  callAI,
  createSession,
  processTurn,
  transcribeAudio,
  getSession,
  getSessionsForPatient,
  getLatestSession,
  softDeleteSession,
};
