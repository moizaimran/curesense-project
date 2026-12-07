# /pipeline/finalize end to end, with GLiNER, retrieval, openFDA and every LLM
# call faked. Checks how the steps are wired together, not medical quality.
import pytest

import api.app as app_module
from glinker.diagnosis import assessment as A
from glinker.diagnosis import doctor_report as D
from glinker.diagnosis import patient_summary as P

TRANSCRIPT = "Patient: Crushing chest pain for 30 minutes, sweating. Doctor: Any medicines? Patient: Warfarin."

ASSESSMENT_REPLY = {
    "interpretedDiagnoses": [
        {"disease": "Acute myocardial infarction", "icdCode": "I21.9", "plausibility": "likely",
         "clinicalReason": "Crushing chest pain with sweating", "patientNote": "A possible heart attack."},
        {"disease": "Costochondritis", "icdCode": "M94.0", "plausibility": "unlikely",
         "clinicalReason": "Pain not reproducible", "patientNote": ""},
    ],
    "medicationFlags": [],
    # The model "forgets" the warning — the code-based safety net must still raise it
    "emergencyWarning": {"triggered": False, "reason": "", "message": ""},
}


@pytest.fixture
def pipeline(monkeypatch):
    app_module.app.config["TESTING"] = True
    monkeypatch.setattr(app_module, "run_gliner", lambda text: [{"text": "chest pain", "label": "symptom"}])
    monkeypatch.setattr(app_module, "finalize_report", lambda *a: {
        "entities": [{"keyword": "chest pain", "category": "symptom"}, {"keyword": "Warfarin", "category": "medication"}],
        "ragQueries": ["acute chest pain sweating", "", ""],
        "diagnosticQuery": "acute coronary syndrome",
        "medications": [{"name": "Warfarin", "genericName": "warfarin"}],
    })
    monkeypatch.setattr(app_module, "retrieve_context", lambda queries: [{"text": "ACS guideline", "source": "NICE", "title": "Chest pain", "score": 0.82}])
    monkeypatch.setattr(app_module, "get_medication_info", lambda names, generic: {"Warfarin": {"label_found": True}})
    monkeypatch.setattr(A, "call_llm", lambda *a, **k: ASSESSMENT_REPLY)
    monkeypatch.setattr(D, "call_llm", lambda *a, **k: {"patientComplaintSummary": "Chest pain", "ragSummary": "ACS likely"})
    monkeypatch.setattr(P, "call_llm", lambda *a, **k: {"referralSpecialty": "Cardiologist", "selfCareGuidance": []})
    return app_module.app.test_client()


def finalize(client, **extra):
    body = {"full_transcript_text": TRANSCRIPT, "specialties": ["Cardiologist", "General Physician"], **extra}
    return client.post("/pipeline/finalize", json=body)


def test_transcript_is_required(pipeline):
    assert pipeline.post("/pipeline/finalize", json={"full_transcript_text": "   "}).status_code == 400


def test_emergency_reaches_the_response_even_when_the_model_missed_it(pipeline):
    res = finalize(pipeline)
    assert res.status_code == 200
    warning = res.get_json()["emergencyWarning"]
    assert warning["triggered"] is True
    assert "myocardial infarction" in warning["reason"].lower()


def test_unlikely_diagnoses_are_left_out_of_the_ranking(pipeline):
    ranked = finalize(pipeline).get_json()["rankedDiseases"]
    assert [d["icd_code"] for d in ranked] == ["I21.9"]
    assert ranked[0]["confidence"] == 90.0


def test_all_parts_of_the_report_are_returned(pipeline):
    body = finalize(pipeline).get_json()
    assert body["doctorReport"]["ragSummary"] == "ACS likely"
    assert body["patientSummary"]["referralSpecialty"] == "Cardiologist"
    assert body["medicationInfo"] == {"Warfarin": {"label_found": True}}
    assert body["ragQuery"] == "acute chest pain sweating"


def test_retrieval_and_drug_lookup_failures_do_not_break_the_report(pipeline, monkeypatch):
    def down(*a, **k):
        raise ConnectionError("service down")
    monkeypatch.setattr(app_module, "retrieve_context", down)
    monkeypatch.setattr(app_module, "get_medication_info", down)
    res = finalize(pipeline)
    assert res.status_code == 200
    body = res.get_json()
    assert body["retrievedSources"] == [] and body["medicationInfo"] == {}
    assert body["emergencyWarning"]["triggered"] is True


def test_a_report_writer_crash_still_returns_the_assessment(pipeline, monkeypatch):
    def boom(*a, **k):
        raise TimeoutError("model timeout")
    monkeypatch.setattr(D, "call_llm", boom)
    monkeypatch.setattr(P, "call_llm", boom)
    res = finalize(pipeline)
    assert res.status_code == 200
    body = res.get_json()
    assert body["emergencyWarning"]["triggered"] is True
    assert body["patientSummary"]["referralSpecialty"] == "General Physician"


def test_the_model_is_forced_to_return_every_field_the_pipeline_reads():
    # /pipeline/finalize reads d["disease"], d["icdCode"], d["plausibility"] and
    # d["clinicalReason"] directly (api/app.py, step 8). That is only safe because
    # OpenAI's strict structured output guarantees these fields. If this test fails,
    # either keep them required + strict, or make step 8 use .get() for them.
    from glinker.diagnosis.assessment_prompts import ASSESSMENT_SCHEMA
    assert ASSESSMENT_SCHEMA["strict"] is True
    item = ASSESSMENT_SCHEMA["schema"]["properties"]["interpretedDiagnoses"]["items"]
    assert {"disease", "icdCode", "plausibility", "clinicalReason"} <= set(item["required"])
    assert set(item["properties"]["plausibility"].get("enum", [])) >= {"likely", "possible", "unlikely"}
