# ==============================================================================
# glinker/diagnosis/patient_history.py
#
# Generates a 2-3 sentence overview of a patient's recent medical history
# from their last N discharge summaries.  Used during the finalize pipeline so
# the reviewing doctor sees patterns across consultations.
# ==============================================================================
import json

from glinker.utils import call_llm

PATIENT_HISTORY_PROMPT = (
    "You receive a list of discharge summaries from a patient's previous consultations "
    "(oldest first) and produce a brief medical history overview for a reviewing clinician.\n"
    "\n"
    "Write 2–3 sentences covering:\n"
    "  - Recurring or related conditions/complaints.\n"
    "  - Treatments previously given that are relevant to the current presentation.\n"
    "  - Any patterns, escalations, or notable changes over time.\n"
    "\n"
    "Rules:\n"
    "  - Clinical language. Factual — only what the summaries state.\n"
    "  - Do not speculate about diagnoses not mentioned.\n"
    "  - If the summaries describe entirely unrelated complaints, briefly list them.\n"
    "  - Return only the JSON the schema requires — no extra text."
)

PATIENT_HISTORY_SCHEMA = {
    "name"  : "patient_history_summary",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "summary": {"type": "string"},
        },
        "required"            : ["summary"],
        "additionalProperties": False,
    },
}


def generate_patient_history_summary(discharge_summaries: list[str]) -> str:
    """
    Takes a list of discharge summary strings (oldest-first, up to 5) and
    returns a 2-3 sentence patient history overview.
    Returns an empty string if the list is empty or the LLM call fails.
    """
    if not discharge_summaries:
        return ""

    # Numbered list so the LLM understands chronological order
    numbered = "\n".join(
        f"{i + 1}. {s.strip()}" for i, s in enumerate(discharge_summaries) if s.strip()
    )
    if not numbered:
        return ""

    payload  = json.dumps({"previousDischargeSummaries": numbered})
    messages = [
        {"role": "system", "content": PATIENT_HISTORY_PROMPT},
        {"role": "user",   "content": payload},
    ]

    fallback = {"summary": ""}
    result   = call_llm(messages, PATIENT_HISTORY_SCHEMA, "discharge_max_tokens", fallback, "patient_history")
    return result.get("summary", "")
