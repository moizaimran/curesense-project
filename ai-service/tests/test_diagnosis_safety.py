# Safety logic of the diagnosis pipeline, with the LLM faked.
#
# These tests check OUR code, not the model's medical judgement:
#  · the code-based emergency safety net (emergency_flags.py) always fires for
#    a "likely" life-threatening diagnosis, even when the model forgets;
#  · model failures fall back to safe defaults and never corrupt them;
#  · medication flags are only marked "verified" when an official label exists;
#  · patients are only referred to specialties that exist in the app.
# The model's medical quality is checked separately by the evaluation set (eval/).
import copy

import pytest

from glinker.diagnosis import assessment as A
from glinker.diagnosis import doctor_report as D
from glinker.diagnosis import patient_summary as P
from glinker.diagnosis.emergency_flags import EMERGENCY_RED_FLAGS, check_emergency, check_emergency_list


# ── the red-flag table ───────────────────────────────────────────────────────

@pytest.mark.parametrize("code, word", [
    ("I63.9", "stroke"),            # ischaemic stroke, leaf code
    ("I21.4", "myocardial"),        # heart attack
    ("A41.9", "sepsis"),
    ("I26.99", "pulmonary embolism"),
    ("G00.9", "meningitis"),
    ("T78.2", "anaphylactic"),
    ("K35.80", "appendicitis"),
    ("O00.1", "ectopic"),
    ("I60.7", "subarachnoid"),
    ("J93.0", "pneumothorax"),
])
def test_life_threatening_codes_are_flagged(code, word):
    reason = check_emergency(code)
    assert reason and word in reason.lower()


@pytest.mark.parametrize("code", ["J06.9", "K29.70", "R51", "M54.5", "G44.2", "N39.0", ""])
def test_common_non_emergency_codes_are_not_flagged(code):
    # common cold, gastritis, headache, low back pain, tension headache, UTI, empty
    assert check_emergency(code) is None


def test_matching_ignores_case_and_spaces():
    assert check_emergency("  i21.0 ") == check_emergency("I21.0")


def test_a_shorter_parent_code_still_warns():
    # Disease retrieval can return "I71" (aneurysm/dissection) — erring towards a warning
    assert "dissection" in check_emergency("I71").lower()
    assert "thunderclap" in check_emergency("G44.53").lower()


def test_every_red_flag_entry_matches_itself():
    for prefix, reason in EMERGENCY_RED_FLAGS.items():
        assert check_emergency(prefix) == reason


def test_only_likely_diagnoses_trigger_the_alarm():
    possible_only = [{"disease": "Aortic dissection", "icdCode": "I71.0", "plausibility": "possible"}]
    assert check_emergency_list(possible_only) is None

    likely = possible_only + [{"disease": "Myocardial infarction", "icdCode": "I21.9", "plausibility": "likely"}]
    hit = check_emergency_list(likely)
    assert hit == {"triggered": True, "reason": check_emergency("I21.9"), "icdCode": "I21.9"}


# ── merging the model's warning with the code check ──────────────────────────

def test_model_warning_is_kept_when_the_model_raises_it():
    llm = {"triggered": True, "reason": "Chest pain with sweating", "message": "Call 1122 now."}
    assert A._merge_emergency(llm, {"triggered": True, "reason": "x", "icdCode": "I21"}) is llm


def test_code_check_overrides_a_model_that_missed_the_emergency():
    llm = {"triggered": False, "reason": "", "message": ""}
    merged = A._merge_emergency(llm, {"triggered": True, "reason": "Heart attack", "icdCode": "I21.9"})
    assert merged["triggered"] is True
    assert merged["reason"] == "Heart attack"
    assert "I21.9" in merged["message"] and "emergency" in merged["message"].lower()


def test_no_warning_when_neither_source_fires():
    llm = {"triggered": False, "reason": "", "message": ""}
    assert A._merge_emergency(llm, None) == llm


# ── the full assessment step, model faked ─────────────────────────────────────

@pytest.fixture
def fake_llm(monkeypatch):
    """Replace the model call in assessment.py; the test sets the reply."""
    calls = []

    def fake(messages, schema, token_key, fallback, label):
        calls.append({"messages": messages, "schema": schema})
        return fake.reply if fake.reply is not None else fallback

    fake.reply = None
    fake.calls = calls
    monkeypatch.setattr(A, "call_llm", fake)
    return fake


def assess(**kw):
    args = dict(verified_entities=[], ranked_diseases=[], medication_info={}, retrieved_chunks=[], transcript_text="t")
    args.update(kw)
    return A.generate_diagnosis_assessment(**args)


def test_safety_net_fires_when_the_model_lists_a_likely_emergency_but_forgets_the_warning(fake_llm):
    fake_llm.reply = {
        "interpretedDiagnoses": [{"disease": "Pulmonary embolism", "icdCode": "I26.9", "plausibility": "likely"}],
        "medicationFlags": [],
        "emergencyWarning": {"triggered": False, "reason": "", "message": ""},
    }
    result = assess()
    assert result["emergencyWarning"]["triggered"] is True
    assert "pulmonary embolism" in result["emergencyWarning"]["reason"].lower()


def test_model_failure_falls_back_safely_and_never_corrupts_the_fallback(fake_llm):
    before = copy.deepcopy(A._ASSESSMENT_FALLBACK)
    first = assess()
    second = assess()
    assert first["interpretedDiagnoses"] == [] and first["emergencyWarning"]["triggered"] is False
    assert second == first
    assert A._ASSESSMENT_FALLBACK == before


def test_medication_flags_are_verified_only_with_an_official_label(fake_llm):
    meds = {"Warfarin": {"label_found": True}, "Herbal X": {"label_found": False}}
    fake_llm.reply = {
        "interpretedDiagnoses": [],
        "medicationFlags": [{"drug": "Warfarin", "flag": "Bleeding risk"}, {"drug": "Herbal X", "flag": "Unknown"}],
        "emergencyWarning": {"triggered": False, "reason": "", "message": ""},
    }
    flags = {f["drug"]: f["verified"] for f in assess(medication_info=meds)["medicationFlags"]}
    assert flags == {"Warfarin": True, "Herbal X": False}
    # …and the model may only name the medications it was given
    drug_schema = fake_llm.calls[0]["schema"]["schema"]["properties"]["medicationFlags"]["items"]["properties"]["drug"]
    assert drug_schema["enum"] == ["Warfarin", "Herbal X"]


def test_interview_checkpoint_diseases_are_merged_without_changing_the_originals():
    ranked = [{"disease": "Migraine", "icd_code": "G43.9", "confidence": 95.0}]
    interview = [
        {"name": "Migraine", "icdCode": "G43.9", "confidence": 0.8},
        {"name": "Cluster headache", "icdCode": "G44.0", "confidence": 0.4},
    ]
    merged = A._merge_interview_diseases(ranked, interview)
    assert merged[0]["confidence"] == 100.0           # boosted by 10%, capped at 100
    assert merged[1]["disease"] == "Cluster headache" and merged[1]["confidence"] == 40.0
    assert ranked == [{"disease": "Migraine", "icd_code": "G43.9", "confidence": 95.0}]


# ── patient summary and doctor report ────────────────────────────────────────

def test_patient_is_only_referred_to_a_specialty_that_exists(monkeypatch):
    specialties = ["Cardiologist", "Neurologist", "General Physician"]
    monkeypatch.setattr(P, "call_llm", lambda *a, **k: {"referralSpecialty": "Astrologer"})
    out = P.generate_patient_summary({}, [], [], {}, specialties=specialties)
    assert out["referralSpecialty"] == "General Physician"

    monkeypatch.setattr(P, "call_llm", lambda *a, **k: {"referralSpecialty": "Cardiologist"})
    assert P.generate_patient_summary({}, [], [], {}, specialties=specialties)["referralSpecialty"] == "Cardiologist"


def test_patient_summary_survives_a_model_crash(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("OpenAI is down")
    monkeypatch.setattr(P, "call_llm", boom)
    out = P.generate_patient_summary({}, [], [], {"Paracetamol": {}})
    assert out["referralSpecialty"] == "General Physician"
    assert out["selfCareGuidance"] == [] and out["medicationNotes"] == []


def test_doctor_report_keeps_the_assessment_flags_and_survives_a_crash(monkeypatch):
    def boom(*a, **k):
        raise TimeoutError("slow model")
    monkeypatch.setattr(D, "call_llm", boom)
    flags = [{"drug": "Warfarin", "flag": "Bleeding risk", "verified": True}]
    out = D.generate_doctor_report({"medicationFlags": flags}, [], [])
    assert out["medicationFlags"] == flags
    assert out["ragSummary"] == D._DOCTOR_REPORT_FALLBACK["ragSummary"]
