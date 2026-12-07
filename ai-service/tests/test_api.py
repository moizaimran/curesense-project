# HTTP endpoints of the AI service (api/app.py), with every model call faked.
import pytest

import api.app as app_module
from glinker import config
from glinker.utils import parse_json_response


@pytest.fixture
def client():
    app_module.app.config["TESTING"] = True
    return app_module.app.test_client()


@pytest.fixture
def fake_turn(monkeypatch):
    """Replace the LLM interview turn; records the history it was given."""
    calls = []

    def fake(history, patient_text):
        calls.append({"history": history, "patient_text": patient_text})
        return {"status": "continue", "message": "Where is the pain?", "correctedPatientText": patient_text,
                "questionType": "text", "options": [], "sessionName": "Chest pain", "off_topic": False}

    monkeypatch.setattr(app_module, "run_interview_turn", fake)
    return calls


def system_notes(call):
    return [m["content"] for m in call["history"] if m["role"] == "system"]


# ── /interview/turn ──────────────────────────────────────────────────────────

def test_turn_requires_turn_number_and_text(client, fake_turn):
    assert client.post("/interview/turn", json={"patient_text": "hi"}).status_code == 400
    assert client.post("/interview/turn", json={"turn_number": 1, "patient_text": "   "}).status_code == 400
    assert fake_turn == []


def test_turn_cap_closes_the_interview_without_calling_the_model(client, fake_turn):
    cap = config.LLM_CONFIG["interview_max_turns"]
    res = client.post("/interview/turn", json={"turn_number": cap, "patient_text": "still hurts"})
    assert res.status_code == 200
    assert res.get_json()["status"] == "complete"
    assert fake_turn == []


def test_early_turns_forbid_finishing(client, fake_turn):
    client.post("/interview/turn", json={"turn_number": 3, "patient_text": "my chest hurts"})
    assert any("MUST NOT set status=complete" in n for n in system_notes(fake_turn[0]))


def test_later_turns_may_finish(client, fake_turn):
    client.post("/interview/turn", json={"turn_number": 9, "patient_text": "that's all"})
    assert not any("MUST NOT set status=complete" in n for n in system_notes(fake_turn[0]))


def test_premature_complete_overridden_at_response_level(client, monkeypatch):
    """Response-level guard: LLM returning complete before MIN_TURNS must be blocked
    regardless of the prompt-level hint — this exercises the post-LLM override."""
    def early_complete(history, patient_text):
        return {"status": "complete", "message": "Thank you, that's all I need.",
                "correctedPatientText": patient_text, "questionType": "text",
                "options": [], "sessionName": "", "off_topic": False}

    monkeypatch.setattr(app_module, "run_interview_turn", early_complete)

    for turn in (1, 3, 7):  # all below MIN_TURNS_BEFORE_COMPLETE = 8
        body = client.post(
            "/interview/turn", json={"turn_number": turn, "patient_text": "runny nose"}
        ).get_json()
        assert body["status"] == "continue", f"turn {turn}: expected continue, got {body['status']}"
        assert "Thank you" not in body["message"], f"turn {turn}: closing message should be replaced"

    # Turn 8+ must NOT be blocked — the guard only applies below the threshold
    body = client.post(
        "/interview/turn", json={"turn_number": 8, "patient_text": "runny nose"}
    ).get_json()
    assert body["status"] == "complete", "turn 8 should be allowed to complete"


def test_differential_phase_then_closing_phase(client, fake_turn, monkeypatch):
    monkeypatch.setattr(app_module, "build_differential_prompt", lambda d: "DIFFERENTIAL-PHASE")
    monkeypatch.setattr(app_module, "build_closing_prompt", lambda d: "CLOSING-PHASE")
    diseases = [{"name": "Migraine", "icdCode": "G43.9", "confidence": 0.8}]

    client.post("/interview/turn", json={"turn_number": 7, "patient_text": "a", "differential_diseases": diseases})
    client.post("/interview/turn", json={"turn_number": 11, "patient_text": "b", "differential_diseases": diseases})
    assert "DIFFERENTIAL-PHASE" in system_notes(fake_turn[0])
    assert "CLOSING-PHASE" in system_notes(fake_turn[1])


def test_session_name_only_returned_when_requested(client, fake_turn):
    plain = client.post("/interview/turn", json={"turn_number": 2, "patient_text": "a"}).get_json()
    named = client.post("/interview/turn", json={"turn_number": 1, "patient_text": "a", "request_session_name": True}).get_json()
    assert plain["sessionName"] == ""
    assert named["sessionName"] == "Chest pain"


# ── other endpoints: input validation and error mapping ──────────────────────

@pytest.mark.parametrize("path", ["/interview/checkpoint", "/images/analyze-pdf", "/analyze/xray", "/analyze/ct-mri"])
def test_missing_input_is_a_400(client, path):
    assert client.post(path, json={}).status_code == 400


def test_unreadable_scan_is_a_422_and_model_failure_a_502(client, monkeypatch):
    def unreadable(_):
        raise ValueError("Not a medical image")
    monkeypatch.setattr(app_module, "analyze_xray", unreadable)
    res = client.post("/analyze/xray", json={"image_base64": "abc"})
    assert res.status_code == 422
    assert "Not a medical image" in res.get_json()["error"]

    def broken(_):
        raise RuntimeError("SageMaker endpoint is down")
    monkeypatch.setattr(app_module, "analyze_xray", broken)
    assert client.post("/analyze/xray", json={"image_base64": "abc"}).status_code == 502


# ── /discharge/generate ──────────────────────────────────────────────────────

def test_discharge_generate_missing_complaint_is_400(client):
    res = client.post("/discharge/generate", json={})
    assert res.status_code == 400
    assert "patient_complaint_summary" in res.get_json()["error"]


def test_discharge_generate_blank_complaint_is_400(client):
    res = client.post("/discharge/generate", json={"patient_complaint_summary": "   "})
    assert res.status_code == 400


def test_discharge_generate_returns_summary(client, monkeypatch):
    monkeypatch.setattr(
        "glinker.diagnosis.discharge.generate_discharge_summary",
        lambda *a, **kw: "Patient discharged in stable condition."
    )
    res = client.post("/discharge/generate", json={
        "patient_complaint_summary": "Fever for 3 days.",
        "prescription_items": [{"medicine": "Paracetamol", "strength": "500mg"}],
        "doctor_feedback": {"notes": "Viral illness."},
        "session_name": "Fever",
    })
    assert res.status_code == 200
    assert res.get_json()["summary"] == "Patient discharged in stable condition."


def test_discharge_generate_empty_prescription_still_works(client, monkeypatch):
    monkeypatch.setattr(
        "glinker.diagnosis.discharge.generate_discharge_summary",
        lambda *a, **kw: "No medications prescribed."
    )
    res = client.post("/discharge/generate", json={"patient_complaint_summary": "Mild rash."})
    assert res.status_code == 200


def test_discharge_generate_null_feedback_still_works(client, monkeypatch):
    monkeypatch.setattr(
        "glinker.diagnosis.discharge.generate_discharge_summary",
        lambda *a, **kw: "Routine discharge."
    )
    res = client.post("/discharge/generate", json={
        "patient_complaint_summary": "Stomach pain.",
        "doctor_feedback": None,
    })
    assert res.status_code == 200


def test_discharge_generate_llm_failure_returns_502(client, monkeypatch):
    def boom(*a, **kw):
        raise RuntimeError("LLM is down")
    monkeypatch.setattr("glinker.diagnosis.discharge.generate_discharge_summary", boom)
    res = client.post("/discharge/generate", json={"patient_complaint_summary": "Cough."})
    assert res.status_code == 502


# ── /pipeline/finalize — patient history summary ─────────────────────────────

def test_finalize_accepts_prior_discharge_summaries(client, monkeypatch):
    """prior_discharge_summaries is accepted without error; patientHistorySummary
    is returned (may be empty string when LLM is mocked to return "")."""
    # Minimal mocks so the finalize endpoint runs without real models
    monkeypatch.setattr(app_module, "run_gliner", lambda t: [])
    monkeypatch.setattr(app_module, "finalize_report",
                        lambda t, e, m=None: {"entities": [], "ragQueries": [], "diagnosticQuery": "", "medications": []})
    monkeypatch.setattr(app_module, "retrieve_context", lambda q: [])
    monkeypatch.setattr(app_module, "get_medication_info", lambda n, g: {})
    monkeypatch.setattr(app_module, "generate_diagnosis_assessment",
                        lambda **kw: {"interpretedDiagnoses": [], "emergencyWarning": {"triggered": False, "reason": "", "message": ""}})
    monkeypatch.setattr(app_module, "generate_doctor_report",
                        lambda *a, **kw: {"patientComplaintSummary": ".", "ragSummary": "."})
    monkeypatch.setattr(app_module, "generate_patient_summary",
                        lambda *a, **kw: {})
    monkeypatch.setattr(
        "glinker.diagnosis.patient_history.generate_patient_history_summary",
        lambda s: "Patient has had two prior visits for respiratory illness."
    )

    res = client.post("/pipeline/finalize", json={
        "full_transcript_text": "I have a cough.",
        "prior_discharge_summaries": ["First visit: fever.", "Second visit: cough."],
    })
    assert res.status_code == 200
    body = res.get_json()
    assert "patientHistorySummary" in body
    assert body["patientHistorySummary"] == "Patient has had two prior visits for respiratory illness."


def test_finalize_empty_prior_summaries_skips_history_call(client, monkeypatch):
    """When prior_discharge_summaries is [] the history LLM call is skipped."""
    monkeypatch.setattr(app_module, "run_gliner", lambda t: [])
    monkeypatch.setattr(app_module, "finalize_report",
                        lambda t, e, m=None: {"entities": [], "ragQueries": [], "diagnosticQuery": "", "medications": []})
    monkeypatch.setattr(app_module, "retrieve_context", lambda q: [])
    monkeypatch.setattr(app_module, "get_medication_info", lambda n, g: {})
    monkeypatch.setattr(app_module, "generate_diagnosis_assessment",
                        lambda **kw: {"interpretedDiagnoses": [], "emergencyWarning": {"triggered": False, "reason": "", "message": ""}})
    monkeypatch.setattr(app_module, "generate_doctor_report",
                        lambda *a, **kw: {"patientComplaintSummary": ".", "ragSummary": "."})
    monkeypatch.setattr(app_module, "generate_patient_summary",
                        lambda *a, **kw: {})

    called = []
    def should_not_be_called(s):
        called.append(s)
        return "unexpected"

    # Patch inside the app module's local scope where it imports
    import glinker.diagnosis.patient_history as ph_module
    monkeypatch.setattr(ph_module, "generate_patient_history_summary", should_not_be_called)

    res = client.post("/pipeline/finalize", json={
        "full_transcript_text": "I have a cough.",
        "prior_discharge_summaries": [],
    })
    assert res.status_code == 200
    assert res.get_json()["patientHistorySummary"] == ""
    assert called == []  # history generator was never called


# ── JSON helper used for every LLM reply ─────────────────────────────────────

def test_parse_json_response_handles_fences_and_truncation():
    assert parse_json_response('{"a": 1}', "stop", {}, "t") == {"a": 1}
    assert parse_json_response('```json\n{"a": 2}\n```', "stop", {}, "t") == {"a": 2}
    fallback = {"status": "continue"}
    assert parse_json_response('{"a": "cut off mid', "length", fallback, "t") is fallback
    assert parse_json_response(None, "stop", fallback, "t") is fallback
