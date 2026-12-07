# CureSense — Stage 8 Coverage Baseline

Captured: 2026-12-07, branch `stage-8-coverage`, before any test or configuration changes.

---

## Test suite inventory

| Area | Test files | Framework |
|---|---|---|
| Backend | 32 files in `backend/tests/` | Jest + mongodb-memory-server |
| Web | 18 files in `web/src/__tests__/` | Vitest + jsdom + React Testing Library |
| Mobile | 20 files in `mobile/__tests__/` | Jest (jest-expo preset) |
| AI service | 5 files in `ai-service/tests/` | Pytest + Flask test client |
| E2E (web) | 8 spec files in `web/e2e/` | Playwright (Chromium) |
| System | `web/playwright.system.config.ts` | Playwright (real backend + web) |

---

## Baseline results

### Backend (Jest)

```
Test Suites: 3 failed, 26 passed, 29 total
Tests:       6 failed, 554 passed, 560 total
```

**Coverage:**

| Metric | Value | Measured / Total |
|---|---:|---|
| Statements | 82.93% | 3518 / 4242 |
| Branches | 69.75% | 2318 / 3323 |
| Functions | 85.61% | 607 / 709 |
| Lines | 86.21% | 3176 / 3684 |

**Failing tests (6):**

| File | Test | Root cause |
|---|---|---|
| `tests/session.test.js` | completion turn — Flask returns complete | MIN_TURNS guard added after tests were written — guard intercepts `complete` on fresh session (turn 1) |
| `tests/session.test.js` | finalize pipeline error on the last turn → 502 | Same root cause — cascading mock failure |
| `tests/session.test.js` | finalize timeout is not retried → session failed | Same root cause |
| `tests/session.test.js` | interview_diseases passed to finalize on completion | Same root cause |
| `tests/auth.test.js` | stores a bcrypt hash | Flaky HTTP parser error (passes in isolation) — test-ordering interference with open connections |
| `tests/doctorCnic.test.js` | sendVerificationLinkEmail called after successful registration | Flaky (passes in isolation) — depends on test execution order when S3 mock state is polluted |

**Weakest-covered modules (baseline):**

| File | Statements | Branches |
|---|---:|---:|
| `services/notificationService.js` | 21.1% | 0% |
| `services/imageService.js` | 51.7% | 45.0% |
| `services/paymentService.js` | 56.1% | 51.5% |
| `controllers/paymentController.js` | 70.6% | 0% |
| `services/doctorService.js` | 64.3% | 62.9% |
| `config/safepay.js` | 0% | 0% |

---

### Web (Vitest)

```
Test Files:  18 passed (18)
Tests:       147 passed (147)
```

**Coverage (JS/JSX only — TS/TSX excluded by config bug):**

| Metric | Value | Measured / Total |
|---|---:|---|
| Statements | 34.57% | 940 / 2719 |
| Branches | 31.19% | 772 / 2475 |
| Functions | 28.24% | 268 / 949 |
| Lines | 36.93% | 844 / 2285 |

**Config issue:** `vitest.config.js` `include` and `coverage.include` both limited to `*.{js,jsx}`, excluding TypeScript source files. However, inspection shows the web source tree contains **0 `.ts`/`.tsx` files** — the codebase is entirely JS/JSX. The Stage 7 report's "36.9% JS-only" note was correct but slightly misleading: there are no TypeScript sources to exclude.

---

### Mobile (Jest + jest-expo)

```
Test Suites: 21 passed, 21 total
Tests:       163 passed, 163 total
```

**Coverage:**

| Metric | Value | Measured / Total |
|---|---:|---|
| Statements | 48.57% | 1414 / 2911 |
| Branches | 44.26% | 1147 / 2591 |
| Functions | 44.27% | 371 / 838 |
| Lines | 50.04% | 1249 / 2496 |

**Weakest-covered modules:** All `app/(auth)/*.tsx`, `app/(patient)/*.tsx`, `components/MultiSelect.tsx`, `components/PdfButton.tsx`, `utils/auth.ts`, `utils/feeFilter.ts`, `utils/unreadReplies.ts` — all at 0%.

---

### AI service (Pytest)

```
84 passed in 12.84s
```

**Coverage:**

| Metric | Value | Measured / Total |
|---|---:|---|
| Statements | 48% | 567 / 1190 |

**Weakest-covered modules:**

| File | Coverage |
|---|---:|
| `glinker/rag/ingestion.py` | 0% |
| `glinker/disease/disease_retrieval.py` | 0% |
| `glinker/rag/retrieval.py` | 18% |
| `glinker/rag/corpus.py` | 18% |
| `glinker/diagnosis/finalize.py` | 29% |
| `glinker/images/pdf_analysis.py` | 22% |

---

## Existing CI configuration

| Job | Trigger | Coverage enforced |
|---|---|---|
| `backend` | backend/** or contracts/** change | Yes — `jest --coverage` with thresholds in `jest.config.js` |
| `web` | web/** change | Yes — `vitest --coverage` with thresholds in `vitest.config.js` |
| `web-e2e` | web/** change | No |
| `system` | backend/** or web/** change | No |
| `ai` | ai-service/** change | Yes — `--cov-fail-under=45` |
| `mobile` | mobile/** change | Yes — thresholds in `package.json` |
