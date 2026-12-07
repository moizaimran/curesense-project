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


# ── JSON helper used for every LLM reply ─────────────────────────────────────

def test_parse_json_response_handles_fences_and_truncation():
    assert parse_json_response('{"a": 1}', "stop", {}, "t") == {"a": 1}
    assert parse_json_response('```json\n{"a": 2}\n```', "stop", {}, "t") == {"a": 2}
    fallback = {"status": "continue"}
    assert parse_json_response('{"a": "cut off mid', "length", fallback, "t") is fallback
    assert parse_json_response(None, "stop", fallback, "t") is fallback
