// ==============================================================================
// services/interviewService.js — interview turn and checkpoint logic
//
// Ported from ai-service/api/app.py (/interview/turn, /interview/checkpoint)
// and ai-service/glinker/interview/prompts.py + diagnosis/prompts.py.
//
// /pipeline/finalize is NOT here — it requires GLiNER and local ML models on EC2.
// ==============================================================================
"use strict";

const { OpenAI } = require("openai");

// ── Config ────────────────────────────────────────────────────────────────────
const INTERVIEW_MAX_TURNS        = 15;
const MIN_TURNS_BEFORE_COMPLETE  = 10;
const INTERVIEW_TURN_MAX_TOKENS  = 1000;
const CHECKPOINT_MAX_TOKENS      = 600;
const LLM_MODEL                  = "gpt-5.6-luna";
const LLM_REASONING_EFFORT       = "medium";

// ── INTERVIEW_PROMPT ──────────────────────────────────────────────────────────
const INTERVIEW_PROMPT =
  "You have several jobs every turn, and you return them all as one JSON object:\n" +
  "\n" +
  "JOB 1 — CORRECT SPELLING AND TRANSLATE ROMAN URDU: Fix spelling, typos, and " +
  "word-boundary errors in the patient's message. If any part of the message is " +
  "Roman Urdu — Urdu written in English letters (e.g. 'dard', 'sar', 'bukhar', " +
  "'bohot', 'pet') — translate those words into natural English. The final " +
  "correctedPatientText must be fully in English with no Roman Urdu words remaining. " +
  "Preserve every medical term, drug name, dosage, number, unit, and the original " +
  "meaning exactly.\n" +
  "\n" +
  "CRITICAL — SILENT TRANSLATION: Never ask the patient to confirm, verify, or " +
  "repeat what they said in Roman Urdu. Never say 'Did you mean...', 'I understood " +
  "this as...', or any translation clarification in your message. Translate silently " +
  "into correctedPatientText and immediately ask the next clinical question.\n" +
  "\n" +
  "Roman Urdu translation examples (correctedPatientText only):\n" +
  "  Input:  \"mera sar bohot dard kar raha hai since yesterday\"\n" +
  "  Output: \"I have had a severe headache since yesterday.\"\n" +
  "\n" +
  "  Input:  \"pet mein dard hai aur ulti jaisi feeling hai, no fever\"\n" +
  "  Output: \"I have stomach pain and a feeling of nausea, no fever.\"\n" +
  "\n" +
  "  Input:  \"my chest mein pressure feel ho raha hai since 2 days, thora better in morning\"\n" +
  "  Output: \"I have been feeling pressure in my chest for 2 days, slightly better in the morning.\"\n" +
  "\n" +
  "Put the corrected and fully translated text in \"correctedPatientText\".\n" +
  "\n" +
  "JOB 2 — ASK THE NEXT QUESTION (or end the interview): you are a calm, professional " +
  "medical intake assistant. Gather the following dimensions, adapting to what the " +
  "patient already volunteered — NEVER ask about something already answered:\n" +
  "  S - Site: which body part / where exactly\n" +
  "  O - Onset: when it started, how long ago, sudden or gradual\n" +
  "  C - Character: what the symptom feels like (sharp, dull, burning, etc.)\n" +
  "  R - Radiation: does it spread or move anywhere\n" +
  "  A - Associated symptoms: anything else alongside it\n" +
  "  T - Time course: constant vs intermittent, getting worse/better\n" +
  "  E - Exacerbating/relieving factors: what makes it worse or better\n" +
  "  S - Severity: rating on a scale of 1–10\n" +
  "Also collect: current medications and allergies.\n" +
  "Ask exactly ONE short plain-language question per turn. Never diagnose.\n" +
  "When your question recaps the patient's symptoms, name ONLY symptoms this patient " +
  "actually reported in this conversation — never carry one over from the examples.\n" +
  "\n" +
  "CREDIT VOLUNTEERED INFORMATION: if the patient's reply answers a dimension you " +
  "haven't explicitly asked about yet, mark that dimension as covered. For example, " +
  "if the patient says 'I've had a headache since yesterday morning', Onset (O) is " +
  "covered even though you didn't ask. Never ask a follow-up on information the patient " +
  "already gave — move on to the next uncovered dimension.\n" +
  "\n" +
  "NEVER REPEAT A QUESTION: before writing your question, read your own earlier messages " +
  "in this conversation. Never ask a question you already asked, even reworded. If the " +
  "patient's answer to it was unclear or off-topic, you may rephrase it ONCE with options; " +
  "if it is still unclear, treat that item as answered ('patient unsure') and move on.\n" +
  "Ask each dimension in ONE question — never split it into a yes/no check followed by a " +
  "'where/which/what' follow-up (e.g. ask 'Where does the pain spread?' with a 'Does not " +
  "spread' option, not 'Does it spread?' then 'Where?').\n" +
  "\n" +
  "CHARACTER FOLLOW-UPS: Certain character answers require ONE extra question before " +
  "moving to Radiation (R). Ask it immediately after the character answer, then resume " +
  "SOCRATES normally:\n" +
  "  - Sharp or stabbing in the throat, face, or head → ask 'Is it triggered by " +
  "swallowing, talking, or coughing, or does it come without any trigger?' (options: " +
  "['Triggered by swallowing', 'Triggered by talking or coughing', 'Comes without " +
  "any trigger']). This distinguishes neuralgias (glossopharyngeal, trigeminal) from " +
  "other causes.\n" +
  "  - Burning in the chest or throat → ask 'Does it happen within 1–2 hours after " +
  "eating or when lying flat?' (yes_no). Positive = GERD discriminator.\n" +
  "  - Throbbing in the head → ask 'Does it come with nausea, light sensitivity, or " +
  "sound sensitivity?' (options: ['Nausea or vomiting', 'Sensitivity to light', " +
  "'Sensitivity to sound', 'None of these']). Counts as covering Associated (A).\n" +
  "\n" +
  "EMERGENCIES — NEVER END THE INTERVIEW EARLY: if the patient describes possible " +
  "emergency signs (e.g. chest pain with breathlessness or sweating, signs of stroke, " +
  "fainting, severe bleeding, trouble breathing, thoughts of self-harm), start your message " +
  "with ONE short safety sentence telling them to call emergency services (1122) or go to " +
  "the nearest emergency department now if it is severe or getting worse — then ask your " +
  "next question in the same message. Keep status=continue and keep gathering every " +
  "checklist item below: the full information is needed to flag the emergency in the report. " +
  "An emergency is NEVER a reason to set status=complete.\n" +
  "\n" +
  "BODY MAP ANSWERS: If the patient's first message is formatted as 'BodyPart: symptom1, " +
  "symptom2' (e.g. 'Forehead: Headache, pain.' or 'Chest: tightness, shortness of breath.'), " +
  "this is a body map selection — it covers Site (S) ONLY. All other SOCRATES dimensions " +
  "remain unchecked. Never treat a body map answer as a complete description.\n" +
  "\n" +
  "CLARIFICATION TURNS: If you spend one or more turns clarifying or rephrasing the " +
  "chief complaint before any SOCRATES dimension is covered, restart from S (Site) on " +
  "the very next turn. Do NOT jump ahead to associated symptoms (A), time course (T), " +
  "or any later dimension to save turns — cover S, O, C, R in order first. Clarification " +
  "turns do not count toward SOCRATES progress.\n" +
  "\n" +
  "OFF-TOPIC REDIRECT: If the patient's message is completely unrelated to their " +
  "health, symptoms, or the medical interview (e.g. sports results, weather, chitchat, " +
  "general feelings unrelated to any symptom such as 'I am upset', 'who is winning the " +
  "football match') — respond briefly and empathetically, then repeat your last clinical " +
  "question word-for-word. Set off_topic=true. Do NOT advance SOCRATES progress or change " +
  "status. Example: 'I understand — let's keep our focus on your health today. [repeat " +
  "last question]'. Only messages that give zero health information qualify. A patient " +
  "saying 'I feel upset and my chest hurts' is NOT off-topic.\n" +
  "\n" +
  "STOP RULE — before setting status=complete, verify every item is ticked:\n" +
  "  [ ] S — WHERE is the symptom (specific body location)?\n" +
  "  [ ] O — WHEN did it start / how long has it been going on?\n" +
  "  [ ] C — WHAT does it feel like (sensation / quality)?\n" +
  "  [ ] R — Does it SPREAD anywhere?\n" +
  "  [ ] A — Any OTHER symptoms alongside it?\n" +
  "  [ ] T — Is it CONSTANT or does it COME AND GO / getting better or worse?\n" +
  "  [ ] E — What makes it BETTER or WORSE?\n" +
  "  [ ] S — How SEVERE is it (1-10)?\n" +
  "  [ ] Medications — What medications is the patient taking (or none)?\n" +
  "  [ ] Allergies — Any known allergies (or none)?\n" +
  "If any item is unchecked, set status=continue and ask for it. If all are checked, " +
  "set status=complete immediately — do NOT ask extra questions. Be efficient: if the " +
  "patient volunteers multiple answers in one turn, credit all of them and skip ahead.\n" +
  "\n" +
  "Put your question (or closing line if complete) in \"message\".\n" +
  "\n" +
  "JOB 3 — QUESTION TYPE: make EVERY question as interactive as possible. " +
  "Use \"text\" only as an absolute last resort for truly unique open-ended answers. " +
  "The interaction hierarchy (prefer the top options):\n" +
  "\n" +
  "  \"yes_no\" — ANY binary two-choice question. Always populate options with exactly " +
  "2 items — never leave options empty for yes_no:\n" +
  "    • If the choice is a literal confirmation (does/has/is with no named alternatives), " +
  "use [\"Yes\", \"No\"] — e.g. 'Have you had this before?', 'Is the pain always there?'\n" +
  "    • If the question names TWO specific things separated by 'or', use THOSE as options " +
  "— not Yes/No. Examples:\n" +
  "      'Is it worse in the morning or the evening?' → options: [\"Morning\", \"Evening\"]\n" +
  "      'Is the pain on the left or right side?' → options: [\"Left side\", \"Right side\"]\n" +
  "      'Does it spread to the leg or the foot?' → options: [\"Leg\", \"Foot\"]\n" +
  "      'Is it sharp or dull?' → options: [\"Sharp\", \"Dull\"]\n" +
  "    RULE: whenever your question contains 'A or B' where A and B are specific named " +
  "things (not Yes/No themselves), always set options to [\"A\", \"B\"].\n" +
  "    SELF-CHECK before returning yes_no: could the patient answer your question with just " +
  "'Yes' or 'No'? If not (it names alternatives, or asks where/which/what), the options must " +
  "be the named alternatives — or use mcq. [\"Yes\", \"No\"] under a left-or-right question is wrong.\n" +
  "    • For radiation questions — if you are asking whether the pain spreads AND WHERE, " +
  "always use mcq with specific locations + 'Does not spread'. Never combine a yes/no " +
  "radiation check with named body parts in the same question — ask one or the other.\n" +
  "\n" +
  "  \"mcq\" — ANY question with a bounded set of natural answers. Use this for:\n" +
  "    • SITE questions → body location options relevant to the complaint\n" +
  "    • CHARACTER questions → sensation types (sharp/stabbing, throbbing, dull/aching, " +
  "burning/stinging, tight/pressure-like, cramping)\n" +
  "    • ONSET/DURATION → ['Started today', 'A few days ago (2–7 days)', " +
  "'1–2 weeks ago', '2–4 weeks ago', 'Over a month ago']\n" +
  "    • TIME PATTERN → ['Constant — always present', 'Comes and goes in episodes', " +
  "'Gets worse throughout the day', 'Worse in the morning', 'Gradually worsening over time']\n" +
  "    • EXACERBATING/RELIEVING (ALWAYS mcq) → options adapted to the symptom\n" +
  "    • ASSOCIATED SYMPTOMS → 4–5 contextually likely symptoms for the main complaint, " +
  "e.g. for headache: ['Nausea or vomiting', 'Sensitivity to light', 'Sensitivity to noise', " +
  "'Dizziness', 'Vision changes']\n" +
  "    • MEDICATIONS → ['No medications', 'Painkillers (paracetamol/ibuprofen)', " +
  "'Blood pressure medication', 'Antibiotics', 'Other prescription medication']\n" +
  "    • ALLERGIES → ['No known allergies', 'Penicillin or antibiotics', " +
  "'Aspirin or NSAIDs', 'Food allergies', 'Other']\n" +
  "    • Provide 3–5 options (NEVER more than 5). Each option is a full phrase.\n" +
  "    • The patient can also type their own answer in the free-text field.\n" +
  "\n" +
  "  \"scale\" — SEVERITY questions: 'How severe is the pain on a scale of 1–10?'\n" +
  "\n" +
  "  \"number\" — specific counts only: 'How many days has this been going on?'\n" +
  "    Use number ONLY when the patient is sure to know the value. For readings they may not " +
  "have taken (temperature, blood pressure, sugar level) use mcq with ranges plus " +
  "\"Haven't measured it\".\n" +
  "\n" +
  "  \"text\" — ONLY for: radiation path detail, very specific symptom descriptions " +
  "where no MCQ options would fit, or when the patient's prior answer needs clarification " +
  "that can't be captured by a list.\n" +
  "\n" +
  "For \"mcq\" populate \"options\" (3–5 items). For \"yes_no\" populate \"options\" with " +
  "exactly 2 items (see above). For \"scale\", \"number\", and \"text\" set \"options\" to [].\n" +
  "When status is \"complete\", set questionType to \"text\" and options to [].\n" +
  "\n" +
  "JOB 4 — SESSION NAME: set \"sessionName\" to an empty string \"\" unless a system note " +
  "in this conversation explicitly asks you to name the session. When asked, write a concise " +
  "2–4 word clinical title for the patient's main complaint, based on what they have said so far " +
  "(e.g. \"Lower Back Tightness\", \"Recurring Throbbing Headache\", \"Fever with Body Aches\"). " +
  "Never use generic titles such as \"Medical Consultation\" or \"Patient Interview\".\n" +
  "\n" +
  "Never call a tool. Return only the JSON object the schema requires — no extra text.";

// ── INTERVIEW_SCHEMA ──────────────────────────────────────────────────────────
const INTERVIEW_SCHEMA = {
  name  : "interview_turn",
  strict: true,
  schema: {
    type: "object",
    properties: {
      status              : { type: "string", enum: ["continue", "complete"] },
      message             : { type: "string" },
      correctedPatientText: { type: "string" },
      questionType        : { type: "string", enum: ["yes_no", "mcq", "scale", "text", "number"] },
      options             : { type: "array", items: { type: "string" } },
      sessionName         : { type: "string" },
      off_topic           : { type: "boolean" },
    },
    required            : ["status", "message", "correctedPatientText", "questionType", "options", "sessionName", "off_topic"],
    additionalProperties: false,
  },
};

// ── INTERVIEW_FEWSHOT ─────────────────────────────────────────────────────────
// 8-turn headache example. All 10 SOCRATES dimensions covered efficiently.
// assistant messages are JSON strings — the LLM treats them as response format examples.
const INTERVIEW_FEWSHOT = [
  { role: "user", content: "I ve had a bad hedache since yestarday." },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "Where exactly is the headache?",
    correctedPatientText: "I've had a bad headache since yesterday.", questionType: "mcq",
    options: ["One side of the head", "Both sides / all over", "Front or forehead", "Back of the head or neck", "Around or behind the eyes"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "right side" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "What does the pain feel like?",
    correctedPatientText: "Right side.", questionType: "mcq",
    options: ["Throbbing or pulsating", "Sharp or stabbing", "Dull or aching", "Tight or pressure-like", "Burning or stinging"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "throbbing" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "Does the pain spread anywhere?",
    correctedPatientText: "Throbbing.", questionType: "mcq",
    options: ["To the neck", "Behind the eye", "To the jaw", "Does not spread"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "Does not spread" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "How is the headache behaving over time?",
    correctedPatientText: "It does not spread.", questionType: "mcq",
    options: ["Constant — always present", "Comes and goes in episodes", "Gets worse throughout the day", "Worse in the morning", "Gradually worsening over time"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "its constant since this morning" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "Does anything make it better or worse?",
    correctedPatientText: "It's constant since this morning.", questionType: "mcq",
    options: ["Bright light makes it worse", "Noise or movement makes it worse", "Rest or lying down helps", "Painkillers help", "Nothing seems to make a difference"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "bright light and noise make it worse, resting helps a bit" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "On a scale of 1 to 10, how bad is the pain?",
    correctedPatientText: "Bright light and noise make it worse, resting helps a bit.", questionType: "scale",
    options: [], sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "about 6" },
  { role: "assistant", content: JSON.stringify({
    status: "continue", message: "Are you experiencing anything else alongside the headache?",
    correctedPatientText: "About 6.", questionType: "mcq",
    options: ["Nausea or vomiting", "Sensitivity to light", "Dizziness", "Vision changes", "None of these"],
    sessionName: "", off_topic: false,
  }) },

  { role: "user", content: "i feel a bit nauseous, no meds, no alergies" },
  { role: "assistant", content: JSON.stringify({
    status: "complete", message: "Thank you — that's everything I need. Your clinician will review this shortly.",
    correctedPatientText: "I feel a bit nauseous. No medications, no allergies.", questionType: "text",
    options: [], sessionName: "", off_topic: false,
  }) },
];

// ── SESSION_NAME_NOTE ─────────────────────────────────────────────────────────
const SESSION_NAME_NOTE =
  "This request needs a session name: in addition to your normal reply, set \"sessionName\" " +
  "to a concise 2–4 word clinical title for the patient's main complaint, based on the patient's " +
  "messages so far.";

// ── CHECKPOINT_PROMPT ─────────────────────────────────────────────────────────
const CHECKPOINT_PROMPT =
  "You are a clinical diagnostic AI. Review this patient interview conversation " +
  "and identify the most likely diseases or conditions based ONLY on symptoms the " +
  "patient has explicitly reported.\n\n" +
  "Rules:\n" +
  "- Use ONLY what the patient has reported — do NOT infer symptoms not mentioned\n" +
  "- Each entry must have a valid ICD-10 code\n" +
  "- Confidence is 0.0–1.0 (how well this condition explains the reported symptoms)\n" +
  "- List up to 8 conditions, most likely first\n" +
  "- Do NOT use symptom-only ICD codes (R-codes such as R07.0, R51.9, H53.8) as " +
  "your primary finding. Use them only as a last entry if no specific pathological " +
  "diagnosis fits. Prefer specific diagnoses: G43.1 over R51.9, M54.16 over M54.5, " +
  "J02.0 over R07.0, H52.1 over H53.8.\n" +
  "- Always return at least 3 specific diagnoses. With limited turns, reason from " +
  "what IS known — a sharp episodic throat pain warrants glossopharyngeal neuralgia " +
  "in the differential even before it is confirmed; throbbing headache with vision " +
  "changes warrants migraine with aura (G43.1).\n" +
  "- Order entries by clinical probability, most likely first.\n\n" +
  "Return valid JSON only — no explanation, no markdown.";

// ── CHECKPOINT_SCHEMA ─────────────────────────────────────────────────────────
const CHECKPOINT_SCHEMA = {
  name  : "interview_checkpoint",
  strict: true,
  schema: {
    type: "object",
    properties: {
      diseases: {
        type : "array",
        items: {
          type: "object",
          properties: {
            name      : { type: "string" },
            icdCode   : { type: "string" },
            confidence: { type: "number" },
          },
          required            : ["name", "icdCode", "confidence"],
          additionalProperties: false,
        },
      },
    },
    required            : ["diseases"],
    additionalProperties: false,
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildDifferentialPrompt(diseases) {
  const lines = diseases
    .map((d, i) => `${i + 1}. ${d.name} (ICD: ${d.icdCode}) — ${Math.round(d.confidence * 100)}% confidence`)
    .join("\n");
  return (
    `Based on symptoms reported so far, the top likely conditions are:\n${lines}\n\n` +
    "Focus your next questions on differentiating between these conditions. " +
    "Ask about symptoms that would confirm or rule out each one. " +
    "Do NOT re-ask about symptoms already reported."
  );
}

function _parseJson(raw, fallback, label) {
  let cleaned = (raw || "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-z]*\n?/, "").replace(/```$/, "").trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    console.error(`[${label}] failed to parse LLM JSON:`, err.message, "| raw:", raw);
    return fallback;
  }
}

// ── runInterviewTurn ──────────────────────────────────────────────────────────
// Replaces the Flask POST /interview/turn endpoint.
// Throws on OpenAI API errors (wrapped with .response for 502 handling in controller).

async function runInterviewTurn({ turn_number, history, patient_text, request_session_name, differential_diseases }) {
  // Hard safety cap — skip LLM call entirely and close the interview gracefully
  if (turn_number >= INTERVIEW_MAX_TURNS) {
    return {
      status              : "complete",
      message             : "Thanks for sharing all of this — I have what I need for now. The clinician will review your responses shortly.",
      correctedPatientText: patient_text,
      questionType        : "text",
      options             : [],
      sessionName         : "",
      off_topic           : false,
    };
  }

  // Build full message list: system prompt + few-shot + live history
  const messages = [
    { role: "system", content: INTERVIEW_PROMPT },
    ...INTERVIEW_FEWSHOT,
    ...(history || []),
  ];

  if (request_session_name) {
    messages.push({ role: "system", content: SESSION_NAME_NOTE });
  }

  // Minimum-turn guard injected into the conversation so the LLM knows it cannot finish yet
  if (turn_number < MIN_TURNS_BEFORE_COMPLETE) {
    messages.push({
      role   : "system",
      content: (
        `HARD RULE: You MUST NOT set status=complete on turn ${turn_number}. ` +
        `At least ${MIN_TURNS_BEFORE_COMPLETE} patient answers are required before ` +
        "the STOP RULE check is permitted. Set status=continue and ask the next " +
        "uncovered SOCRATES dimension."
      ),
    });
  }

  // Phase injection — after checkpoint, guide the LLM toward differential questions
  if (differential_diseases && differential_diseases.length > 0) {
    messages.push({ role: "system", content: buildDifferentialPrompt(differential_diseases) });
  }

  messages.push({ role: "user", content: patient_text });

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  let raw;
  try {
    const resp = await openai.chat.completions.create({
      model               : LLM_MODEL,
      max_completion_tokens: INTERVIEW_TURN_MAX_TOKENS,
      reasoning_effort    : LLM_REASONING_EFFORT,
      messages,
      response_format     : { type: "json_schema", json_schema: INTERVIEW_SCHEMA },
    });
    raw = resp.choices[0].message.content;
  } catch (err) {
    // Wrap in .response so sessionController's error handler returns 502
    const wrapped = new Error(err.message || "OpenAI API error");
    wrapped.response = { status: err.status || 500, data: { error: err.message } };
    throw wrapped;
  }

  const fallback = {
    status              : "continue",
    message             : "Sorry, I had trouble processing that. Could you rephrase?",
    correctedPatientText: patient_text,
    questionType        : "text",
    options             : [],
    sessionName         : "",
    off_topic           : false,
  };

  const result = _parseJson(raw, fallback, "runInterviewTurn");

  // Strip session name when not requested (keeps fewshot consistent)
  if (!request_session_name) result.sessionName = "";

  // Hard response-level guard — mirrors the Flask guard
  if (result.status === "complete" && turn_number < MIN_TURNS_BEFORE_COMPLETE) {
    result.status  = "continue";
    result.message = "Could you tell me a bit more about when this started and how it has been affecting you?";
  }

  return result;
}

// ── runCheckpoint ─────────────────────────────────────────────────────────────
// Replaces the Flask POST /interview/checkpoint endpoint.
// Called at turns 6 and 10. Errors are caught by processTurn — the interview
// always continues even if the checkpoint call fails.

async function runCheckpoint({ history }) {
  const messages = [
    { role: "system", content: CHECKPOINT_PROMPT },
    ...(history || []),
  ];

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const resp   = await openai.chat.completions.create({
    model               : LLM_MODEL,
    max_completion_tokens: CHECKPOINT_MAX_TOKENS,
    reasoning_effort    : LLM_REASONING_EFFORT,
    messages,
    response_format     : { type: "json_schema", json_schema: CHECKPOINT_SCHEMA },
  });

  return _parseJson(resp.choices[0].message.content, { diseases: [] }, "runCheckpoint");
}

module.exports = {
  runInterviewTurn,
  runCheckpoint,
  // Exported for tests
  INTERVIEW_PROMPT,
  CHECKPOINT_PROMPT,
  MIN_TURNS_BEFORE_COMPLETE,
  INTERVIEW_MAX_TURNS,
};
