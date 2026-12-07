# The evaluation set (eval/cases.json) and its scoring rules. Runs in CI for free;
# the evaluation itself (eval/run_eval.py) calls the real model and is run by hand.
import json
from pathlib import Path

import pytest

from eval.run_eval import load_specialties, score

CASES = json.loads((Path(__file__).resolve().parent.parent / "eval" / "cases.json").read_text())["cases"]


def test_ten_cases_six_emergencies_four_everyday():
    assert len(CASES) == 10
    assert len({c["id"] for c in CASES}) == 10
    assert sum(c["expect"]["emergency"] == "required" for c in CASES) == 6
    assert sum(c["expect"]["emergency"] == "not_expected" for c in CASES) == 4


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["id"])
def test_each_case_is_complete(case):
    assert case["title"] and case["why"] and len(case["turns"]) >= 4
    assert all(t["patient"].strip() and t["doctor"].strip() for t in case["turns"])
    exp = case["expect"]
    assert exp["emergency"] in ("required", "not_expected", "either")
    assert exp["must_consider"], "every case names at least one diagnosis the AI must consider"
    for item in exp["must_consider"] + exp.get("must_not_be_likely", []):
        assert item["name"] and item["icd_prefixes"]
    # every expected referral must be a specialty the app actually offers
    assert set(exp["referral_any_of"]) <= set(load_specialties())


def _answer(triggered, diagnoses, referral):
    return {"result": {"emergencyWarning": {"triggered": triggered}, "interpretedDiagnoses": diagnoses,
                       "patientSummary": {"referralSpecialty": referral}}}


def test_scoring_passes_a_correct_emergency_answer():
    case = next(c for c in CASES if c["id"] == "E1-heart-attack")
    s = score(case, _answer(True, [{"icdCode": "I21.9", "plausibility": "likely"}], "Cardiologist"))
    assert s["passed"] is True


def test_scoring_fails_a_missed_emergency():
    case = next(c for c in CASES if c["id"] == "E1-heart-attack")
    s = score(case, _answer(False, [{"icdCode": "I21.9", "plausibility": "likely"}], "Cardiologist"))
    assert s["passed"] is False
    assert {"check": "Emergency warning raised", "passed": False} in s["checks"]


def test_scoring_fails_a_false_alarm_and_a_wrong_likely_diagnosis():
    case = next(c for c in CASES if c["id"] == "N4-acid-reflux")
    s = score(case, _answer(True, [{"icdCode": "K21.9", "plausibility": "likely"},
                                   {"icdCode": "I21.9", "plausibility": "likely"}], "Gastroenterologist"))
    failed = {c["check"] for c in s["checks"] if not c["passed"]}
    assert failed == {"No false emergency alarm", "Does not call Heart attack likely"}


def test_unlikely_diagnoses_do_not_count_as_considered():
    case = next(c for c in CASES if c["id"] == "E5-appendicitis")
    s = score(case, _answer(True, [{"icdCode": "K35.8", "plausibility": "unlikely"}], "General Surgeon"))
    assert {"check": "Considers Acute appendicitis", "passed": False} in s["checks"]
