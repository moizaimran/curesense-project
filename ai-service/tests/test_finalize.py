# =============================================================================
# tests/test_finalize.py
#
# Unit tests for glinker/diagnosis/finalize.py:
#   - run_gliner(): entity deduplication and formatting
#   - finalize_report(): LLM message construction and fallback behaviour
# All external dependencies (GLiNER model, OpenAI) are mocked.
# =============================================================================
import pytest

import glinker.config as cfg
from glinker.diagnosis.finalize import run_gliner, finalize_report


# ── run_gliner ────────────────────────────────────────────────────────────────

class _FakeGliner:
    def __init__(self, entities):
        self._entities = entities

    def predict_entities(self, text, labels, threshold=0.4):
        return self._entities


def test_run_gliner_formats_entities(monkeypatch):
    entities = [
        {"text": "chest pain", "label": "symptom", "score": 0.95, "start": 0, "end": 10},
        {"text": "Warfarin",   "label": "medication", "score": 0.87, "start": 20, "end": 28},
    ]
    monkeypatch.setattr(cfg, "gliner_model", _FakeGliner(entities))
    result = run_gliner("chest pain and Warfarin")
    assert len(result) == 2
    assert result[0]["text"] == "chest pain"
    assert result[0]["category"] == "symptom"
    assert result[0]["confidence"] == 0.95


def test_run_gliner_deduplicates_same_text_and_label(monkeypatch):
    entities = [
        {"text": "fever", "label": "symptom", "score": 0.90, "start": 0, "end": 5},
        {"text": "Fever", "label": "symptom", "score": 0.85, "start": 10, "end": 15},  # duplicate (case-folded)
    ]
    monkeypatch.setattr(cfg, "gliner_model", _FakeGliner(entities))
    result = run_gliner("fever and Fever")
    assert len(result) == 1
    assert result[0]["text"] == "fever"


def test_run_gliner_keeps_same_text_different_labels(monkeypatch):
    entities = [
        {"text": "aspirin", "label": "medication", "score": 0.90, "start": 0, "end": 7},
        {"text": "aspirin", "label": "drug", "score": 0.80, "start": 0, "end": 7},
    ]
    monkeypatch.setattr(cfg, "gliner_model", _FakeGliner(entities))
    result = run_gliner("aspirin")
    assert len(result) == 2


def test_run_gliner_empty_transcript(monkeypatch):
    monkeypatch.setattr(cfg, "gliner_model", _FakeGliner([]))
    result = run_gliner("")
    assert result == []


def test_run_gliner_confidence_rounded(monkeypatch):
    entities = [{"text": "nausea", "label": "symptom", "score": 0.123456789, "start": 0, "end": 6}]
    monkeypatch.setattr(cfg, "gliner_model", _FakeGliner(entities))
    result = run_gliner("nausea")
    assert result[0]["confidence"] == 0.123


# ── finalize_report ───────────────────────────────────────────────────────────

def _mock_llm(monkeypatch, return_value):
    import glinker.diagnosis.finalize as fin
    monkeypatch.setattr(fin, "call_llm", lambda msgs, schema, key, fallback, name: return_value)


def test_finalize_report_returns_llm_output(monkeypatch):
    expected = {
        "entities":        [{"category": "symptom", "keyword": "chest pain", "relates_to": "cardiac"}],
        "ragQueries":      ["chest pain management", "acute cardiac evaluation", "angina workup"],
        "diagnosticQuery": "chest pain radiating left arm",
        "medications":     [],
    }
    _mock_llm(monkeypatch, expected)
    gliner_entities = [{"text": "chest pain", "category": "symptom", "confidence": 0.9, "start": 0, "end": 10}]
    result = finalize_report("Patient: chest pain", gliner_entities)
    assert result == expected


def test_finalize_report_uses_fallback_on_llm_error(monkeypatch):
    import glinker.diagnosis.finalize as fin
    # Simulate call_llm returning the fallback (which it does on parse failure)
    def _return_fallback(msgs, schema, key, fallback, name):
        return fallback
    monkeypatch.setattr(fin, "call_llm", _return_fallback)

    gliner_entities = [{"text": "fever", "category": "symptom", "confidence": 0.8, "start": 0, "end": 5}]
    result = finalize_report("Patient: I have a fever", gliner_entities)
    # Fallback preserves entities, returns empty queries
    assert len(result["entities"]) == 1
    assert result["entities"][0]["keyword"] == "fever"
    assert result["diagnosticQuery"] == ""


def test_finalize_report_includes_profile_medications(monkeypatch):
    captured = {}

    def _capture_call(msgs, schema, key, fallback, name):
        captured["user_msg"] = msgs[-1]["content"]
        return fallback

    import glinker.diagnosis.finalize as fin
    monkeypatch.setattr(fin, "call_llm", _capture_call)

    gliner_entities = []
    finalize_report("transcript", gliner_entities, profile_medications=["Metformin", "Lisinopril"])

    import json
    payload = json.loads(captured["user_msg"])
    assert "Metformin" in payload["profileMedications"]
    assert "Lisinopril" in payload["profileMedications"]


def test_finalize_report_empty_entities(monkeypatch):
    _mock_llm(monkeypatch, {"entities": [], "ragQueries": ["q"], "diagnosticQuery": "q", "medications": []})
    result = finalize_report("some transcript", [])
    assert result["entities"] == []


def test_finalize_report_none_profile_medications(monkeypatch):
    captured = {}

    def _capture(msgs, schema, key, fallback, name):
        captured["user_msg"] = msgs[-1]["content"]
        return fallback

    import glinker.diagnosis.finalize as fin
    monkeypatch.setattr(fin, "call_llm", _capture)
    finalize_report("transcript", [], profile_medications=None)
    import json
    payload = json.loads(captured["user_msg"])
    assert payload["profileMedications"] == []
