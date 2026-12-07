# ==============================================================================
# glinker/diagnosis/discharge.py
#
# Generates a short clinical discharge summary when a doctor completes an
# appointment.  Called by the Flask /discharge/generate endpoint.
# ==============================================================================
import json

from glinker.utils import call_llm

DISCHARGE_PROMPT = (
    "You receive information about a completed patient consultation and produce "
    "a short clinical discharge summary.\n"
    "\n"
    "Write 2–4 sentences covering:\n"
    "  1. Chief complaint / reason for visit (from patientComplaintSummary).\n"
    "  2. Treatment given: medications prescribed (from prescriptionItems) — "
    "     if none, state 'No medications prescribed.'\n"
    "  3. Any relevant doctor notes, recommendations or follow-up instructions "
    "     (from doctorFeedback) — omit this sentence if no feedback was provided.\n"
    "\n"
    "Rules:\n"
    "  - Clinical language suitable for a medical record.\n"
    "  - No diagnosis speculation — only report what is in the inputs.\n"
    "  - Do not repeat information unnecessarily.\n"
    "  - Return only the JSON the schema requires — no extra text."
)

DISCHARGE_SCHEMA = {
    "name"  : "discharge_summary",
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

DISCHARGE_FEWSHOT = [
    {
        "role": "user",
        "content": json.dumps({
            "sessionName"             : "Sore throat and fever",
            "patientComplaintSummary" : (
                "The patient presented with a sore throat and fever of 38.5 °C "
                "for 3 days, with mild difficulty swallowing and no cough."
            ),
            "prescriptionItems": [
                {"medicine": "Amoxicillin", "strength": "500 mg", "dose": "1+0+1", "duration": "7 days"},
                {"medicine": "Paracetamol", "strength": "500 mg", "dose": "1+1+1", "duration": "3 days"},
            ],
            "doctorFeedback": {
                "notes"         : "Likely bacterial pharyngitis.",
                "recommendation": "Complete the full antibiotic course. Return if fever persists beyond 48 hours.",
            },
        }),
    },
    {
        "role": "assistant",
        "content": json.dumps({
            "summary": (
                "The patient was seen for a 3-day history of sore throat and fever of 38.5 °C "
                "with mild dysphagia, consistent with bacterial pharyngitis. "
                "Amoxicillin 500 mg twice daily for 7 days and Paracetamol 500 mg three times "
                "daily for 3 days were prescribed. "
                "The patient was advised to complete the full antibiotic course and to return "
                "if fever persists beyond 48 hours."
            ),
        }),
    },
]


def _fmt_prescription(items: list) -> str:
    if not items:
        return "None."
    lines = []
    for item in items:
        med = item.get("medicine", "")
        if not med:
            continue
        parts = [med]
        if item.get("strength"):
            parts.append(item["strength"])
        if item.get("dose"):
            parts.append(f"dose {item['dose']}")
        if item.get("duration"):
            parts.append(f"for {item['duration']}")
        lines.append(" ".join(parts))
    return "; ".join(lines) if lines else "None."


def generate_discharge_summary(
    patient_complaint_summary: str,
    prescription_items: list | None = None,
    doctor_feedback=None,
    session_name: str = "Consultation",
) -> str:
    """
    Returns a plain-text discharge summary string.
    Falls back to a minimal template if the LLM call fails.
    """
    payload = json.dumps({
        "sessionName"             : session_name or "Consultation",
        "patientComplaintSummary" : patient_complaint_summary,
        "prescriptionItems"       : prescription_items or [],
        "doctorFeedback"          : doctor_feedback,
    })

    messages = [{"role": "system", "content": DISCHARGE_PROMPT}]
    messages.extend(DISCHARGE_FEWSHOT)
    messages.append({"role": "user", "content": payload})

    fallback = {"summary": _build_fallback(patient_complaint_summary, prescription_items)}
    result   = call_llm(messages, DISCHARGE_SCHEMA, "discharge_max_tokens", fallback, "discharge")
    return result.get("summary") or fallback["summary"]


def _build_fallback(complaint: str, items: list | None) -> str:
    summary = f"Patient presented with: {complaint[:300].rstrip('.')}."
    rx = _fmt_prescription(items or [])
    if rx != "None.":
        summary += f" Prescribed: {rx}"
    return summary
