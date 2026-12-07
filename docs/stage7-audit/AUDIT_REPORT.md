# CureSense Stage 7 — Test Coverage & Quality Audit

**Audit date**: 2026-12-07  
**Repository**: `main` branch  
**Auditor**: automated (Claude Code — Stage 7 protocol)  
**Rule**: OBSERVE ONLY — no production code, tests, CI, or dependencies were changed.

---

## Deliverable Index

| # | Document | Contents |
|---|---|---|
| 1 | [PHASE_2_TEST_RUN.md](PHASE_2_TEST_RUN.md) | Full test-suite run — all suites, results, failures |
| 2 | [PHASE_3_COVERAGE.md](PHASE_3_COVERAGE.md) | Overall line coverage per app layer |
| 3 | [PHASE_4_MODULE_COVERAGE.md](PHASE_4_MODULE_COVERAGE.md) | Module-by-module coverage breakdown |
| 4 | [PHASE_6_SECURITY.md](PHASE_6_SECURITY.md) | Security & privacy audit findings |
| 5 | [PHASE_7_TRACEABILITY.md](PHASE_7_TRACEABILITY.md) | Test quality & traceability matrix |
| 6 | [PHASE_9_ROADMAP.md](PHASE_9_ROADMAP.md) | Recommended testing roadmap |
| 7 | [PHASE_11_AI_EVAL.md](PHASE_11_AI_EVAL.md) | AI clinical interview evaluation — 10/10 PASS |

Supporting documents: [PHASE_0_BASELINE.md](PHASE_0_BASELINE.md) · [PHASE_1_MODULE_MAP.md](PHASE_1_MODULE_MAP.md) · [PHASE_5_UNCOVERED.md](PHASE_5_UNCOVERED.md) · [PHASE_8_GAPS.md](PHASE_8_GAPS.md)

---

## Executive Summary

### Test Suite Health

| Suite | Tests | Result |
|---|---|---|
| Backend Jest | 560 | ❌ 5 failures (payment×2, email, HTTP parse×2) |
| Web Vitest | 147 | ✅ All pass |
| Mobile Jest | 163 | ✅ All pass |
| AI service pytest | 83 | ✅ All pass |
| Playwright E2E (web) | 40 | ⚠️ 1 failure (login contrast) |
| Contracts (backend + web) | 11 | ✅ All pass |
| Load test | — | ✅ 102.7 req/s, p95 ≤ 800 ms, 0 errors |
| Full-system Playwright | — | 🔒 BLOCKED (Vite port conflict) |
| Mobile E2E | — | 🔒 NOT FOUND |
| **Total** | **1 004** | **998 pass, 6 fail** |

---

### Coverage Snapshot

| Layer | Lines % | Threshold | Status |
|---|---|---|---|
| Backend | 86.6 % | 85 % | ✅ +1.6 % |
| Web (JS only) | 36.9 % | 35 % | ✅ +1.9 % |
| Mobile | 50.0 % | none | ⚠️ No gate |
| AI service | 51.1 % | none | ⚠️ No gate |

**Note**: Web coverage measures only `.{js,jsx}` source (Vitest config  
`include: ["src/**/*.test.{js,jsx}"]`). TypeScript React components —  
the majority of the web codebase — are entirely excluded.

---

### Top 5 Findings

#### F-1 — 5 Backend Tests Failing (CRITICAL)
Two payment tests confirm production bugs: cancellation does not set  
`refund_due`, and the admin payment-status filter returns 0 results.  
Two auth/doctor tests fail with an HTTP parser error (port collision on macOS).  
One settings test confirms the email notification is not firing.

**Fix before next production deploy.**

#### F-2 — Web TypeScript Components: 0 % Measured Coverage (HIGH)
Vitest `include` only lists `.{js,jsx}`. All React/TypeScript components  
are outside the measurement boundary. Any change to a `.tsx` component  
produces zero CI feedback.

**Fix: add `.ts,.tsx` to Vitest `include` and `coverage.include`.**

#### F-3 — No Coverage Gate on Mobile or AI Service (HIGH)
Test regressions in these two layers are invisible to CI. Any deleted or  
broken test goes undetected until someone runs the suite manually.

**Fix: add `coverageThreshold` to mobile `jest.config.js` and  
`fail_under = 50` to AI service `.coveragerc`.**

#### F-4 — `notificationService.js` at 24 % (MEDIUM)
Push notification dispatch is almost entirely untested. Silent failures  
in this path would not be caught before users stop receiving notifications.

#### F-5 — Doctor Scan Access: No Negative Test (MEDIUM)
The known open issue (doctors can list all patient reports regardless of  
assignment) has no corresponding security test. No assertion prevents a  
regression from accidentally fixing the bug — or making it worse.

---

### Module Coverage Heat Map

| Module | Backend Lines | AI Sub-module | AI Lines |
|---|---|---|---|
| AI Interview | ~98 % ✅ | Diagnosis safety | 85 % ✅ |
| Auth | ~96 % ✅ | Scan analysis | 65 % ⚠️ |
| Appointment | ~93 % ✅ | Interview | 82 % ✅ |
| Patient Mgmt | ~93 % ✅ | API layer | 68 % ⚠️ |
| PDF/Reports | ~95 % ✅ | RAG retrieval | 11 % ❌ |
| Doctor Mgmt | ~83 % ⚠️ | Eval runner | 36 % ⚠️ |
| Scans/Images | ~83 % ⚠️ | Build scripts | 0 % (expected) |
| Payments | ~62 % ❌ | — | — |
| Notifications | ~43 % ❌ | — | — |

---

### Security Summary

| Check | Status |
|---|---|
| CORS | Env-var gated; production restriction is correctly configured |
| Helmet security headers | Applied globally |
| Rate limiting | Auth, write, email, refresh routes all limited |
| JWT | HS256, env-var secret, throws if unset |
| Refresh tokens | MongoDB-stored, TTL-indexed, rotation on use |
| Secrets in code | None found |
| npm: critical vulns | 0 |
| npm: high vulns | 14 — need triage |
| AI service auth | No auth (EC2-internal; depends on security group) |
| Scan privacy | Known open: doctors can list all patient reports |

---

## Checklist Status for User

| Phase | Status | Document |
|---|---|---|
| 0 — Baseline | ✅ Done | PHASE_0_BASELINE.md |
| 1 — Module map | ✅ Done | PHASE_1_MODULE_MAP.md |
| 2 — Test run | ✅ Done | PHASE_2_TEST_RUN.md |
| 3 — Coverage | ✅ Done | PHASE_3_COVERAGE.md |
| 4 — Module coverage | ✅ Done | PHASE_4_MODULE_COVERAGE.md |
| 5 — Uncovered code | ✅ Done | PHASE_5_UNCOVERED.md |
| 6 — Security audit | ✅ Done | PHASE_6_SECURITY.md |
| 7 — Traceability | ✅ Done | PHASE_7_TRACEABILITY.md |
| 8 — Gaps | ✅ Done | PHASE_8_GAPS.md |
| 9 — Roadmap | ✅ Done | PHASE_9_ROADMAP.md |
| 10 — Deliverables | ✅ Done | This document |
| 11 — AI eval (Phase 11) | ✅ Done | PHASE_11_AI_EVAL.md |

---

## Pending User Decisions (from Phase 2)

1. **Full-system Playwright test**: needs `kill 9073` to clear the Vite port lock,  
   then `cd web && npx playwright test -c playwright.system.config.ts`.

2. **SageMaker endpoint** `curesense-medgemma` is `InService` and billing.  
   Delete when done: `aws sagemaker delete-endpoint --endpoint-name curesense-medgemma --region ap-southeast-2`

3. **5 backend failures**: are pre-existing bugs — recommend fixing in a  
   feature branch before the next production deploy.
