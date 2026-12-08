// ==============================================================================
// services/patientHistoryService.js — patient history summary from prior visits
//
// Ported from ai-service/glinker/diagnosis/patient_history.py.
// Runs concurrently with /pipeline/finalize (EC2) since it is fully independent.
// Always returns a string — never throws.
// ==============================================================================
"use strict";

const { OpenAI } = require("openai");

const PATIENT_HISTORY_PROMPT =
  "You receive a list of discharge summaries from a patient's previous consultations " +
  "(oldest first) and produce a brief medical history overview for a reviewing clinician.\n" +
  "\n" +
  "Write 2–3 sentences covering:\n" +
  "  - Recurring or related conditions/complaints.\n" +
  "  - Treatments previously given that are relevant to the current presentation.\n" +
  "  - Any patterns, escalations, or notable changes over time.\n" +
  "\n" +
  "Rules:\n" +
  "  - Clinical language. Factual — only what the summaries state.\n" +
  "  - Do not speculate about diagnoses not mentioned.\n" +
  "  - If the summaries describe entirely unrelated complaints, briefly list them.\n" +
  "  - Return only the JSON the schema requires — no extra text.";

const PATIENT_HISTORY_SCHEMA = {
  name  : "patient_history_summary",
  strict: true,
  schema: {
    type: "object",
    properties: {
      summary: { type: "string" },
    },
    required            : ["summary"],
    additionalProperties: false,
  },
};

// ── generatePatientHistorySummary ─────────────────────────────────────────────
// Takes up to 5 discharge summary strings (oldest-first) and returns a 2-3
// sentence clinical overview. Returns "" if summaries are empty or on any error.
// Called concurrently with callAI(/pipeline/finalize) so it adds zero latency.

async function generatePatientHistorySummary(summaries) {
  if (!summaries || summaries.length === 0) return "";

  const numbered = summaries
    .map((s, i) => `${i + 1}. ${(s || "").trim()}`)
    .filter(Boolean)
    .join("\n");

  if (!numbered) return "";

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const resp   = await openai.chat.completions.create({
      model               : "gpt-5.6-luna",
      max_completion_tokens: 600,
      reasoning_effort    : "medium",
      messages: [
        { role: "system", content: PATIENT_HISTORY_PROMPT },
        { role: "user",   content: JSON.stringify({ previousDischargeSummaries: numbered }) },
      ],
      response_format: { type: "json_schema", json_schema: PATIENT_HISTORY_SCHEMA },
    });
    const parsed = JSON.parse(resp.choices[0].message.content || "{}");
    return parsed.summary || "";
  } catch (err) {
    console.error(`[patientHistory] generatePatientHistorySummary failed: ${err.message}`);
    return "";
  }
}

module.exports = { generatePatientHistorySummary };
