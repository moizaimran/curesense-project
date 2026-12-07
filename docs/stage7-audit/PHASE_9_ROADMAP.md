# Phase 9 — Recommended Testing Roadmap

**Date**: 2026-12-07  
**Branch**: main @ HEAD

---

## Priority Tiers

### Tier 1 — Fix before next production deploy (blockers)

| Task | Why critical | Effort |
|---|---|---|
| Fix 5 backend test failures | CI is red. Payment refund + email bugs are production defects, not test artifacts. | 1–2 days |
| Enable Vitest `.{ts,tsx}` include | Web coverage is currently 0 for most of the codebase. No regression protection for React components. | 2 hours |
| Add mobile coverageThreshold to `jest.config.js` | Without a floor, mobile test deletion is invisible. Set initial floor at current level (~50 %). | 30 min |
| Add `fail_under` to AI service `.coveragerc` | Same problem — set initial floor at ~50 %. | 30 min |
| Kill or fix the full-system Playwright test block | The Vite port-lock issue prevents the full end-to-end test from running in CI. | 1 hour |

---

### Tier 2 — Address within 2 weeks

| Task | Rationale | Effort |
|---|---|---|
| Test `notificationService.js` push dispatch | 24 % coverage, silent failure risk. | 1 day |
| Fix payment branch coverage (refund/void/filter) | Directly linked to 2 failing tests — fixing the tests fixes the bugs and coverage. | 1 day |
| Test `doctorService.js` registration rollback | 69 % — identity image-move failure is already logging errors in the test suite. | 1 day |
| Test `imageService.js` DICOM/S3 error paths | 53 % — DICOM failures would be silent. | 2 days |
| Negative security test: doctor cannot see unassigned scans | Privacy rule is in memory/docs but has no test. | Half day |
| Mock FAISS index for RAG unit tests | RAG pipeline is 11–18 % covered; it runs in production on every interview. | 2 days |

---

### Tier 3 — Address before beta launch

| Task | Rationale | Effort |
|---|---|---|
| Add TypeScript component tests (web) | Vitest now measures TS files after Tier 1 fix. Start with high-traffic pages: Login, Appointment list, Case view, Doctor dashboard. | 1 week |
| Mobile E2E tests (Detox or Maestro) | Navigation flows, real API calls, deep links — none of these are tested. | 2 weeks |
| PDF report regression tests | `imageReport.js` at 63 %; image-in-PDF path is untested. | 2 days |
| AI eval runner unit tests | `eval/run_eval.py` at 36 %; the CLI that scores interview quality has no unit tests. | 1 day |
| SafePay SDK configuration tests | Verifies API-key setup before the first real payment attempt. | Half day |

---

### Tier 4 — Aspirational (post-launch hardening)

| Task | Note |
|---|---|
| Property-based testing for diagnosis safety | Fuzz the emergency-code matcher with generated ICD-10 codes |
| Load test automation in CI | Currently manual; automate as a nightly or pre-deploy gate |
| Contract test expansion | Add contracts for AI service ↔ backend API shape |
| Database migration tests | Test that schema changes apply cleanly to existing data |
| Chaos / failure-mode tests | Kill the AI service mid-interview, kill S3, etc. |

---

## Specific Failing Tests — Fix Guide

### `settings.test.js` — email spy returns `[]`

The test spies on `emailService.sendEmail` but the spy is not being called.  
Check whether `appointmentService` is importing a fresh instance of  
`emailService` (bypassing the spy). Fix: use `jest.mock('../services/emailService')`  
at the top of the test file, or confirm the spy is on the correct module export.

### `payment.test.js` — refund_due not set after cancellation

`appointmentService.cancelAppointment` likely checks a condition before  
setting `payment.status = 'refund_due'`. The test books and pays successfully  
but the status is still `'paid'` after cancellation. Debug the cancellation  
path in `appointmentService.js` — the branch that transitions to `refund_due`  
is probably guarded by an appointment status check that is not met.

### `payment.test.js` — admin filter returns 0

The `/api/appointments/admin?payment_status=paid` query returns 0 results.  
The appointment was booked but the payment may not have been approved in the  
test fixture before the filter query runs. Check that the test fixture  
includes an admin-verified payment step before the GET.

### `auth.test.js` and `doctor.test.js` — Parse Error: Expected HTTP/

Both fail with an HTTP parser error, not a logic assertion. This is  
consistent with a port-collision on macOS where a previous test server is  
still bound to the port. Add `afterAll(() => server.close())` to both test  
files, or check whether `app.js` is leaking an open handle.

---

## Coverage Target Raise Schedule

Raise coverage floors in small steps — each PR that adds meaningful tests  
should bump the threshold by 1–2 % to lock in the improvement.

| Quarter | Backend lines | Web lines | Mobile lines | AI stmts |
|---|---|---|---|---|
| Q4 2026 (now) | 85 % | 35 % | 50 % (new) | 50 % (new) |
| Q1 2027 | 88 % | 50 % | 60 % | 60 % |
| Q2 2027 | 90 % | 65 % | 70 % | 70 % |

---

## Evidence Classification

All recommendations derived from Phases 2–8 findings; no new data gathered  
in this phase. Classification: SOURCE-VERIFIED.
