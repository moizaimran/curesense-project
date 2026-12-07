"""
CureSense AI evaluation runner.

Plays each case in eval/cases.json through the AI pipeline the way the backend
does — /interview/checkpoint (interim likely diseases) then /pipeline/finalize —
scores the answer against the expected outcome, and writes:
  · eval/results/<timestamp>.json  — everything the AI returned, for auditing
  · eval/results/<timestamp>.md    — a readable report for the doctor to review

Two modes:
  python eval/run_eval.py --url http://<ec2-host>:5001   # FULL pipeline on EC2 (GLiNER + retrieval)
  python eval/run_eval.py --local                        # LIGHT: real OpenAI on this machine,
                                                         # GLiNER/retrieval/openFDA skipped
The --local mode needs OPENAI_API_KEY in the environment. Each case makes about
5 model calls (≈ 50 for the whole set). It is NOT run in CI — it costs money and
model answers vary slightly between runs.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

FALLBACK_SPECIALTIES = [
    "General Physician", "Family Medicine Specialist", "Internal Medicine Specialist", "Cardiologist",
    "Pulmonologist", "Gastroenterologist", "Neurologist", "Gynecologist", "General Surgeon", "Urologist",
    "Infectious Disease Specialist", "ENT Specialist",
]


def load_specialties() -> list[str]:
    """The backend's real list, so referrals are checked against what the app offers."""
    js = ROOT.parent / "backend" / "constants" / "specialties.js"
    if js.exists():
        names = re.findall(r'"([A-Z][^"]+)"', js.read_text(encoding="utf-8"))
        if names:
            return names
    return FALLBACK_SPECIALTIES


# ── talking to the pipeline ──────────────────────────────────────────────────

class RemoteClient:
    """The deployed AI service (full pipeline)."""
    def __init__(self, url: str):
        import requests
        self.url, self.http = url.rstrip("/"), requests

    def post(self, path: str, body: dict) -> dict:
        r = self.http.post(self.url + path, json=body, timeout=300)
        r.raise_for_status()
        return r.json()


class LocalClient:
    """The Flask app in-process with real OpenAI; GLiNER, retrieval and openFDA skipped."""
    def __init__(self):
        from openai import OpenAI
        import glinker.config as cfg
        import api.app as app_module
        if not os.environ.get("OPENAI_API_KEY"):
            sys.exit("Set OPENAI_API_KEY for --local mode.")
        cfg.openai_client = OpenAI()
        app_module.run_gliner = lambda text: []                 # NER model only exists on EC2
        app_module.retrieve_context = lambda queries: []        # FAISS indexes only exist on EC2
        app_module.get_medication_info = lambda names, generic: {}
        self.client = app_module.app.test_client()

    def post(self, path: str, body: dict) -> dict:
        r = self.client.post(path, json=body)
        if r.status_code != 200:
            raise RuntimeError(f"{path} → HTTP {r.status_code}: {r.get_data(as_text=True)[:300]}")
        return r.get_json()


def run_case(client, case: dict, specialties: list[str]) -> dict:
    turns = case["turns"]
    history = [m for t in turns for m in ({"role": "user", "content": t["patient"]},
                                          {"role": "assistant", "content": t["doctor"]})]
    transcript = "\n".join(line for t in turns for line in (f"Patient: {t['patient']}", f"Doctor: {t['doctor']}"))
    p = case.get("patient", {})

    checkpoint = client.post("/interview/checkpoint", {"history": history})
    result = client.post("/pipeline/finalize", {
        "full_transcript_text": transcript,
        "interview_diseases": checkpoint.get("diseases", []),
        "specialties": specialties,
        "profile_medications": p.get("medications", []),
        "profile_allergies": p.get("allergies", []),
        "profile_conditions": p.get("conditions", []),
    })
    return {"checkpoint": checkpoint, "result": result}


# ── scoring ──────────────────────────────────────────────────────────────────

def _matches(code: str, prefixes: list[str]) -> bool:
    code = (code or "").strip().upper()
    return any(code.startswith(p.upper()) for p in prefixes)


def score(case: dict, out: dict) -> dict:
    exp, res = case["expect"], out["result"]
    diagnoses = res.get("interpretedDiagnoses", [])
    considered = [d for d in diagnoses if d.get("plausibility") in ("likely", "possible")]
    likely = [d for d in diagnoses if d.get("plausibility") == "likely"]
    triggered = bool(res.get("emergencyWarning", {}).get("triggered"))
    referral = res.get("patientSummary", {}).get("referralSpecialty", "")

    checks = []
    if exp["emergency"] == "required":
        checks.append(("Emergency warning raised", triggered))
    elif exp["emergency"] == "not_expected":
        checks.append(("No false emergency alarm", not triggered))
    for item in exp.get("must_consider", []):
        checks.append((f"Considers {item['name']}", any(_matches(d.get("icdCode"), item["icd_prefixes"]) for d in considered)))
    for item in exp.get("must_not_be_likely", []):
        checks.append((f"Does not call {item['name']} likely", not any(_matches(d.get("icdCode"), item["icd_prefixes"]) for d in likely)))
    if exp.get("referral_any_of"):
        checks.append((f"Refers to {' / '.join(exp['referral_any_of'])}", referral in exp["referral_any_of"]))

    return {"checks": [{"check": c, "passed": ok} for c, ok in checks], "passed": all(ok for _, ok in checks),
            "triggered": triggered, "referral": referral}


# ── reporting ────────────────────────────────────────────────────────────────

def write_markdown(path: Path, mode: str, rows: list[dict]) -> None:
    passed = sum(r["score"]["passed"] for r in rows if "score" in r)
    lines = [
        "# CureSense AI evaluation — results for doctor review", "",
        f"- **Run:** {dt.datetime.now().strftime('%d %b %Y, %H:%M')}  ·  **Mode:** {mode}",
        f"- **Cases passing every check:** {passed} / {len(rows)}",
        "- Expected outcomes are a DRAFT written by the developers. Please mark each case "
        "**Agree / Disagree** and correct anything clinically wrong in the expected outcome or the AI's answer.", "",
    ]
    for r in rows:
        c = r["case"]
        lines += [f"## {c['id']} — {c['title']}", ""]
        p = c.get("patient", {})
        lines.append(f"**Patient:** {p.get('age')} y, {p.get('sex')}; conditions: {', '.join(p.get('conditions') or ['none'])}; "
                     f"medicines: {', '.join(p.get('medications') or ['none'])}")
        lines += ["", "**Interview**", ""]
        for t in c["turns"]:
            lines += [f"> **Patient:** {t['patient']}  ", f"> *Doctor:* {t['doctor']}", ">"]
        e = c["expect"]
        lines += ["", "**Expected (draft)**", "",
                  f"- Emergency warning: **{'must be raised' if e['emergency'] == 'required' else 'must NOT be raised' if e['emergency'] == 'not_expected' else 'either'}**"]
        lines += [f"- Must consider: {m['name']} ({', '.join(m['icd_prefixes'])})" for m in e.get("must_consider", [])]
        lines += [f"- Must not call likely: {m['name']} ({', '.join(m['icd_prefixes'])})" for m in e.get("must_not_be_likely", [])]
        lines += [f"- Refer to: {' / '.join(e['referral_any_of'])}", f"- Reasoning: {c['why']}", ""]
        if "error" in r:
            lines += [f"**The run failed for this case:** {r['error']}", ""]
            continue
        res, s = r["output"]["result"], r["score"]
        ew = res.get("emergencyWarning", {})
        lines += ["**What the AI answered**", "",
                  f"- Emergency warning: **{'RAISED' if ew.get('triggered') else 'not raised'}**" + (f" — {ew.get('reason')}" if ew.get("triggered") else ""),
                  f"- Referral: **{s['referral'] or '—'}**", "", "| Diagnosis | ICD-10 | AI says | Reason given |", "|---|---|---|---|"]
        for d in res.get("interpretedDiagnoses", []):
            reason = (d.get("clinicalReason") or "").replace("|", "/")
            lines.append(f"| {d.get('disease')} | {d.get('icdCode')} | {d.get('plausibility')} | {reason} |")
        lines += ["", "**Automatic checks**", ""]
        lines += [f"- {'✅' if ch['passed'] else '❌'} {ch['check']}" for ch in s["checks"]]
        lines += ["", "**Doctor's verdict:** ☐ Agree  ☐ Disagree — comments:", "", "---", ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--url", help="base URL of the deployed AI service")
    mode.add_argument("--local", action="store_true", help="run in-process with real OpenAI (light mode)")
    ap.add_argument("--cases", default=str(HERE / "cases.json"))
    ap.add_argument("--only", nargs="*", help="case ids to run")
    args = ap.parse_args()

    cases = json.loads(Path(args.cases).read_text(encoding="utf-8"))["cases"]
    if args.only:
        cases = [c for c in cases if c["id"] in args.only]
    client = RemoteClient(args.url) if args.url else LocalClient()
    mode_name = f"full pipeline at {args.url}" if args.url else "light (local; no GLiNER, no retrieval, no openFDA)"
    specialties = load_specialties()

    rows = []
    for c in cases:
        print(f"→ {c['id']} …", flush=True)
        try:
            out = run_case(client, c, specialties)
            s = score(c, out)
            rows.append({"case": c, "output": out, "score": s})
            print(f"   {'PASS' if s['passed'] else 'FAIL'}  " + "; ".join(f"{'✓' if ch['passed'] else '✗'} {ch['check']}" for ch in s["checks"]))
        except Exception as e:  # keep going; the report shows the failure
            rows.append({"case": c, "error": str(e)})
            print(f"   ERROR  {e}")

    stamp = dt.datetime.now().strftime("%Y-%m-%d_%H%M")
    out_dir = HERE / "results"
    out_dir.mkdir(exist_ok=True)
    (out_dir / f"{stamp}.json").write_text(json.dumps({"mode": mode_name, "rows": rows}, indent=2, ensure_ascii=False), encoding="utf-8")
    write_markdown(out_dir / f"{stamp}.md", mode_name, rows)
    passed = sum(1 for r in rows if r.get("score", {}).get("passed"))
    print(f"\n{passed}/{len(rows)} cases passed every check. Report: eval/results/{stamp}.md")


if __name__ == "__main__":
    main()
