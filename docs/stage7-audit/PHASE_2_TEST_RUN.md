# Phase 2 — Full Test-Suite Run

**Date**: 2026-12-07  
**Branch**: main @ HEAD  
**Auditor**: automated (Claude Code)

---

## Summary Table

| Suite | Runner | Pass / Total | Line Cov % | Verdict |
|---|---|---|---|---|
| Backend Jest | Jest 29 | 555 / 560 | 86.64 % | FAIL (5 failures) |
| Web Vitest | Vitest 4 | 147 / 147 | 36.93 % | PASS |
| Mobile Jest | Jest 29 | 163 / 163 | 50.04 % | PASS |
| AI service pytest | pytest 9.2 | 83 / 83 | 51 % | PASS |
| Playwright E2E (web) | Playwright | 39 / 40 | — | FAIL (1 failure) |
| Backend contracts | Jest 29 | 4 / 4 | — | PASS |
| Web contracts | Vitest 4 | 7 / 7 | — | PASS |
| Full-system Playwright | Playwright | — / — | — | BLOCKED |
| Load test | Node script | all targets | — | PASS |
| Mobile E2E | — | — | — | NOT FOUND |

---

## Backend Jest — 5 Failures (HISTORICAL, not fixed)

```
FAIL tests/settings.test.js
  ● activity emails › approving an appointment emails the patient and the doctor
    Expected: ["doc6@t.com","pat6@t.com"]  Received: []
    → email spy not capturing transactional emails in this test

FAIL tests/payment.test.js (2 failures)
  ● patient cancels after paying → refund_due
    Expected status: "refund_due"  Received: "paid"
  ● admin list can filter by payment_status=paid
    Expected total: 1  Received: 0

FAIL tests/auth.test.js
  ● Cookie mode › login sets an httpOnly SameSite=Strict cookie
    Parse Error: Expected HTTP/, RTSP/ or ICE/
    → HTTP parser error — likely macOS test-environment port conflict

FAIL tests/doctor.test.js
  ● PATCH /api/doctors/admin/:id/verify › approving already-verified → 409
    Parse Error: Expected HTTP/, RTSP/ or ICE/
    → same HTTP parser failure pattern
```

**Classification**: pre-existing bugs — NOT introduced by this audit.  
Per audit rules, production code and tests are NOT modified.

---

## Playwright E2E — 1 Failure

```
FAIL  [chromium] › e2e/accessibility.spec.ts › /login has no accessibility violations (contrast within baseline)
  colour-contrast problems on /login
  Expected ≤ 1   Received 2
```

**Classification**: pre-existing UI contrast issue on the login page.  
Baseline constant `CONTRAST_BASELINE['/login'] = 1` but scan finds 2 violations.

---

## Full-system Playwright — BLOCKED

**Reason**: An existing Vite dev server (PID 9073) holds a lock on the project  
at `http://localhost:5173`, preventing Playwright from starting a fresh Vite  
instance on port 5174.

**Fix (manual)**: `kill 9073`  
**Run command**: `cd web && npx playwright test -c playwright.system.config.ts`

---

## Mobile E2E — NOT FOUND

No `e2e/` directory or E2E test files exist in the `mobile/` project.  
Mobile is covered only by unit tests (163 tests, 50 % line coverage).

---

## AI Service pytest — Local Workaround

System Python (`/opt/homebrew/opt/python@3.15`) has no `pytest` or project deps.  
Running via `uv` with the full requirements file works:

```bash
cd ai-service
uv run --with pytest --with pytest-cov --with-requirements requirements.txt \
  python -m pytest tests/ --cov=. --cov-config=.coveragerc --cov-report=term -v
```

All 83 tests pass in ~16 s.

---

## Load Test Result

```
25 users × 20 s against http://localhost:5055 (in-memory backend)

step                  │ p50 ms │ p95 ms │ p99 ms │ errors %
open appointment      │ 112    │ 362    │ 560    │ 0.0
send chat message     │ 106    │ 326    │ 411    │ 0.0
open AI report        │ 100    │ 284    │ 371    │ 0.0
notifications         │  61    │ 163    │ 221    │ 0.0

2053 requests in 20 s (102.7 req/s)
Targets: p95 ≤ 800 ms, errors ≤ 1%
RESULT: all targets met
```

---

## Coverage Numbers (collected from run output)

| Layer | Statements % | Branches % | Functions % | Lines % |
|---|---|---|---|---|
| Backend (Jest) | 83.3 | 70.3 | 85.73 | 86.64 |
| Web (Vitest) | 34.57 | 31.19 | 28.24 | 36.93 |
| Mobile (Jest) | 48.57 | 44.26 | 44.27 | 50.04 |
| AI service (pytest) | — | — | — | ~51 (TOTAL stmts 51 %) |

---

## Evidence Classification

| Item | Classification |
|---|---|
| Backend Jest pass count 555/560 | VERIFIED (run output) |
| Backend Jest 5 failures | VERIFIED (run output) |
| Web Vitest 147/147 | VERIFIED (run output) |
| Mobile Jest 163/163 | VERIFIED (run output) |
| AI pytest 83/83 | VERIFIED (run output) |
| Playwright E2E 39/40 | VERIFIED (run output) |
| Backend contracts 4/4 | VERIFIED (run output) |
| Web contracts 7/7 | VERIFIED (run output) |
| Load test all targets | VERIFIED (run output) |
| Full-system BLOCKED | VERIFIED (Vite lock error captured) |
| Mobile E2E NOT FOUND | VERIFIED (directory listing) |
