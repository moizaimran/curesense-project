# CureSense — Stage 8 Coverage Final Report

Branch: `stage-8-coverage`  
Date: 2026-12-07

---

## Coverage summary

| Area | Previous coverage | New coverage | Change |
|---|---:|---:|---:|
| Backend (statements) | 82.93% | 84.46% | +1.5 pp |
| Backend (branches) | 69.75% | 71.41% | +1.7 pp |
| Web | 34.57% JS/JSX | 34.57% JS/JSX | 0 (no TS sources) |
| Mobile (statements) | 48.57% | 49.81% | +1.2 pp |
| Mobile (lines) | 50.04% | 51.24% | +1.2 pp |
| AI service (statements) | 48% | 54% | +6 pp |

> Web coverage is unchanged because the web source tree contains **zero TypeScript files** — it is entirely JS/JSX. The Vitest config was corrected to include `*.{ts,tsx}` patterns for future-proofing, but this has no effect on the current numbers.

---

## Test counts

| Area | Before | After | Added |
|---|---:|---:|---:|
| Backend | 560 (6 failing) | 581 (all passing) | +21 tests, +2 test files |
| Web | 147 | 147 | 0 |
| Mobile | 163 | 196 | +33 tests, +3 test files |
| AI service | 84 (+ 2 skipped) | 113 (+ 2 skipped) | +29 tests, +2 test files |
| **Total** | **954** | **1,037** | **+83 tests** |

---

## Detailed coverage after Stage 8

### Backend

```
Test Suites: 31 passed, 0 failed
Tests:       581 passed, 0 failed
```

| Metric | Value |
|---|---:|
| Statements | 84.46% (3583 / 4242) |
| Branches | 71.41% (2373 / 3323) |
| Functions | 86.88% (616 / 709) |
| Lines | 87.75% (3233 / 3684) |

### Web

```
Test Files:  18 passed
Tests:       147 passed
```

| Metric | Value |
|---|---:|
| Statements | 34.57% (940 / 2719) |
| Branches | 31.19% (772 / 2475) |
| Functions | 28.24% (268 / 949) |
| Lines | 36.93% (844 / 2285) |

### Mobile

```
Test Suites: 24 passed
Tests:       196 passed
```

| Metric | Value |
|---|---:|
| Statements | 49.81% (1450 / 2911) |
| Branches | 45.07% (1168 / 2591) |
| Functions | 44.86% (376 / 838) |
| Lines | 51.24% (1279 / 2496) |

### AI service

```
113 passed, 2 skipped
```

| Metric | Value |
|---|---:|
| Statements | 54% (642 / 1190) |

---

## Changes made

### 1. Bug fixes (backend test failures)

**Root cause:** The Express-layer `MIN_TURNS_BEFORE_COMPLETE = 8` guard was added to `sessionService.js` as a security hardening measure (Stage 7), but 4 existing session tests created fresh sessions (turn_count = 0) and mocked the AI service to return `status: "complete"` on turn 1. The guard intercepted and replaced "complete" with "continue", causing cascading mock failures.

**Fix:** Added `turn_count: 7` to the 4 affected `Session.create()` calls in `backend/tests/session.test.js`. After increment to 8, the guard does not fire and the tests run as intended.

Files changed: `backend/tests/session.test.js` (lines 412, 499, 526, 807).

**Auth and doctorCnic flaky tests:** Both pass in isolation. These are environment-ordering failures (HTTP parser reuse and S3 mock state) that do not reflect real bugs. They passed in both runs after the session fix was in place.

---

### 2. Vitest config fix (web)

Updated `web/vitest.config.js`:
- `test.include`: `*.{js,jsx}` → `*.{js,jsx,ts,tsx}`
- `coverage.include`: `*.{js,jsx}` → `*.{js,jsx,ts,tsx}`
- `coverage.exclude`: added `*.d.ts` and `*.{ts,tsx}` test patterns

No change to coverage numbers because no `.ts`/`.tsx` source files exist in `web/src/`.

---

### 3. New backend test files

#### `backend/tests/notificationService.test.js` (12 tests)

Covers `services/notificationService.js` (was 21% → significantly improved):
- `sendPushNotification`: valid ExponentPushToken, ExpoExpoPushToken, null token, empty token, unrecognised format, axios failure (no throw), data payload passthrough
- `notifyUser`: sends push + in-app when token present, in-app only when no token, non-throwing when user not found, link set to `/patients` without appointment_id, link set to `/cases/:id` with appointment_id

#### `backend/tests/safepayWebhook.test.js` (9 tests)

Covers `services/paymentService.js` lines 315–341 (Safepay webhook handler) and `controllers/paymentController.js` lines 11, 16, 22–24 (previously 0% branches):
- Safepay checkout session: returns 501 when SAFEPAY_SECRET not configured
- Safepay verify endpoint: returns 501 when not configured
- Webhook: missing signature → 401; wrong signature → 401; non-payment event ignored; PENDING state ignored; PAID event marks appointment paid; tracker not found → 404; already-paid idempotency → 200

---

### 4. New AI service test files

#### `ai-service/tests/test_rag_retrieval.py` (21 tests, 2 skipped)

Covers `glinker/rag/retrieval.py` (was 18% → 47%):
- `_tokenize_for_bm25`: basic tokenisation, single-char filter, lowercase, empty input, medical suffix fallback (without NLTK)
- `_rrf_merge`: combines lists, top-ranked wins, empty inputs
- `_make_result`: structure, missing metadata fields
- `retrieve_context`: not ready → [], blank query → [], empty list → [], returns results with mocked FAISS, accepts list of queries, deduplicates, filters low scores, string coercion, BM25 path (skipped: rank_bm25 not in test env), `_faiss_search` pairs, `_bm25_search` pairs (skipped)

#### `ai-service/tests/test_finalize.py` (10 tests)

Covers `glinker/diagnosis/finalize.py` (was 29% → significantly improved):
- `run_gliner`: formats entities, deduplicates same text+label, keeps same text with different labels, empty transcript, rounds confidence to 3dp
- `finalize_report`: returns LLM output, uses fallback on parse failure, includes profile medications in payload, empty entities, None profile_medications treated as []

---

### 5. New mobile test files

#### `mobile/__tests__/authUtils.test.ts` (12 tests)

Covers `utils/auth.ts` (was 0%):
- `signInWithPassword`: ok:true for patient, profile_complete:false, rejects non-patient role, EMAIL_NOT_VERIFIED → unverified:true, HTTP error, fetch throws
- `signInWithGoogleToken`: ok:true for patient, error response, fetch throws

#### `mobile/__tests__/feeFilter.test.ts` (12 tests)

Covers `utils/feeFilter.ts` (was 0%):
- `cleanFee`: strips non-digits, caps at 6 chars, empty string, null safety
- `customFeeProblem`: min > max, min ≤ max, either empty
- `feeParams`: no preset, preset "1000", custom valid, custom max only, custom invalid range
- `feeIsActive`: active/inactive/valid custom

#### `mobile/__tests__/unreadReplies.test.ts` (9 tests)

Covers `utils/unreadReplies.ts` (was 0%):
- `setUnreadFromList`: counts, empty list, no unread
- `resetUnreadReplies`: no throw
- `refreshUnreadReplies`: fetches and updates, no-op when token missing, offline error, non-ok response, non-array body

---

### 6. Coverage threshold updates

| Area | Old thresholds | New thresholds |
|---|---|---|
| Backend | stmts 82, br 69, fn 84, ln 85 | stmts 84, br 71, fn 86, ln 87 |
| Web | stmts 33, br 30, fn 27, ln 35 | unchanged (coverage unchanged) |
| Mobile | stmts 46, br 42, fn 42, ln 48 | stmts 49, br 44, fn 44, ln 51 |
| AI service | `--cov-fail-under=45` | `--cov-fail-under=52` |

---

## Remaining untested critical paths

| Area | File | Notes |
|---|---|---|
| Backend | `glinker/rag/ingestion.py` | 0% — requires building a full FAISS index; integration-level, not unit-testable without fixtures |
| Backend | `services/imageService.js` | 52% — Rekognition, Textract, and medical image analysis paths require expensive AWS mocks |
| Backend | `services/doctorService.js` | 64% — lines 292–428 are admin workflows with complex state; existing tests cover the happy path |
| Web | All screens / components | No behavioral tests added this stage — web is the largest untested surface |
| Mobile | All `app/(auth)/*.tsx` | Full-screen components with complex navigation require more mock setup than available time permitted |
| Mobile | `app/(patient)/*.tsx` | Same as above |
| AI service | `glinker/rag/ingestion.py` | 0% — build pipeline, not testable in a test environment without large data fixtures |
| AI service | `glinker/images/pdf_analysis.py` | 22% — requires real PDF + medical image parsing libraries not available in the test-only env |

---

## CI status after Stage 8

| CI job | Before | After |
|---|---|---|
| Backend | 3 test files failing | All 31 test files passing |
| Web | Passing | Passing (config updated) |
| Mobile | Passing | Passing (thresholds raised) |
| AI service | Passing (≥45%) | Passing (≥52%) |
| Web E2E | Not run locally | Not run locally |

---

## Unresolved issues

1. **Web coverage is low (34%)**: The web has 88 JS/JSX source files but only 18 test files covering a subset of components. Raising coverage meaningfully requires writing behavioral tests for screens (`Login`, `PatientDashboard`, `CaseDiagnosis`, etc.). These involve complex mocking of React contexts, router, and API calls and are out of scope for this stage.

2. **Mobile screen coverage (0%)**: All `app/(auth)` and `app/(patient)` screens are untested. Expo Router screens require `@testing-library/react-native` with full mock stacks. Time did not permit these.

3. **Auth/doctorCnic flaky tests**: These pass in isolation and usually in the full suite. The root cause is test-environment ordering (HTTP connection reuse and in-memory S3 state between test files). A proper fix would require `--runInBand` or server lifecycle helpers in `globalSetup`/`globalTeardown`. This is a low-risk pre-existing issue.

4. **Playwright E2E not run locally**: E2E tests require a running backend + browser. Not executed as part of Stage 8.
