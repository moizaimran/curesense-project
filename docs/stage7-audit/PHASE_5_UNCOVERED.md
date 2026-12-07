# Phase 5 — Uncovered Code Investigation

**Date**: 2026-12-07  
**Branch**: main @ HEAD

---

## Methodology

Files flagged for investigation: any file with **< 70 % line coverage** that is  
not an offline tool (build scripts, one-time setup utilities).

---

## Backend — Uncovered Sections

### `services/notificationService.js` — 24 % (4/17 lines)

**What it does**: Expo push-notification dispatch (sends token-based  
push notifications to mobile devices).

**Why uncovered**: Tests mock the push-notification infrastructure at  
a higher level. The low-level dispatch path that calls the Expo Push API  
is never exercised.

**Risk**: Silent failures in push delivery would not be caught by any test.

---

### `services/paymentService.js` — 56 % (85/151 lines)

**What it does**: SafePay card payment flow — charge, refund, void, webhook handling.

**Why uncovered**: 2 of the 3 payment tests are currently failing (see Phase 2).  
The refund and void branches are the failing paths: `refund_due` state transition  
and `payment_status` filter query.

**Risk**: Payment cancellation and refund flows are not reliably tested; the  
failures confirm the code has real bugs.

---

### `services/imageService.js` — 53 % (127/241 lines)

**What it does**: Medical image upload, thumbnail generation, DICOM handling,  
S3 put/get for scan files.

**Why uncovered**: Image tests rely on S3 mocking. Large sections of the  
DICOM processing branch (`pydicom` integration) and the error-handling  
paths around failed S3 uploads are not hit.

**Risk**: DICOM upload failures would be silent in the test suite.

---

### `services/doctorService.js` — 69 % (172/250 lines)

**What it does**: Doctor registration (CNIC + selfie), profile update,  
PMDC verification, identity image move from temp to permanent S3.

**Why uncovered**: The identity-image move failure path (`NoSuchKey`) is  
currently producing a console.error in tests (visible in Phase 2 output)  
but the branch that handles the error is not asserted against.  
Also: multi-step registration rollback paths are mostly untested.

---

### `config/db.js` and `config/safepay.js` — 0 %

**Why 0 %**: Both are infrastructure/config modules that run at application  
startup. `db.js` is never imported in the test environment (Jest uses  
mongodb-memory-server which connects separately). `safepay.js` is a SafePay  
SDK wrapper; payment tests stub the HTTP layer.

**Risk level**: Low for `db.js`. Medium for `safepay.js` — the SDK  
configuration surface (env vars for API keys, endpoint base URL) is never  
exercised, so a misconfiguration would not surface in CI.

---

### `utils/date.js` — 50 % (5/10 lines)

**What it does**: Date formatting helpers used in PDF reports and email templates.

**Why uncovered**: Only the `formatDate` path is exercised; edge cases  
(null input, timezone offsets) are not.

---

## AI Service — Uncovered Sections

### `glinker/rag/retrieval.py` — 18 % and `glinker/rag/ingestion.py` — 0 %

**What it does**: The full RAG pipeline: FAISS vector search, BM25 keyword  
search, OpenFDA corpus ingestion, drug-label retrieval.

**Why uncovered**: These require a pre-built FAISS index on disk  
(`data/indexes/`). The index is not committed. Tests mock the retrieval  
interface, so the actual vector math is never run locally.

**Risk**: The FAISS index can become stale or corrupt without any test catching it.

---

### `glinker/images/pdf_analysis.py` — 22 % (14/64 stmts)

**What it does**: PDF medical document analysis — text extraction, layout  
detection, sending to MedGemma or GPT-4V.

**Why uncovered**: Only the entry-point guard is hit. The multimodal model  
calls require an active API key.

---

### `glinker/diagnosis/finalize.py` — 29 % (6/21 stmts)

**What it does**: Assembles the final diagnosis object returned by the  
interview pipeline — merges checkpoint results with the closing assessment.

**Why uncovered**: Only the happy path is tested; the branch where  
checkpoint data is absent or malformed is not hit.

---

### `eval/run_eval.py` — 36 % (50/137 stmts)

**What it does**: End-to-end evaluation runner — sends test cases to the  
live AI service and scores the results.

**Why uncovered**: This is a CLI tool, not imported by the Flask app.  
Tests confirm the eval *data set* structure (`test_eval_set.py`) but the  
runner that calls the live EC2 service is not unit-tested.

---

### `api/run_ec2.py` — 0 %

**Why 0 %**: EC2 entry point (wraps the Flask app for gunicorn). It  
contains only startup wiring and is never imported by the test suite  
(tests import `api.app` directly).

**Risk level**: Low — this is a thin adapter.

---

## Mobile — Uncovered Areas

(Line-level coverage not available; inferred from test file inventory)

| Area | Status |
|---|---|
| Tab navigation flows | Not covered |
| Profile / account settings screen | Not covered |
| Registration + onboarding flow | Not covered |
| Real API error handling in screens | Partially (mocked in unit tests) |
| Background notification handler | Partially (pushNotifications.test.ts) |
| Camera / file picker integration | Not covered |

---

## Web — Uncovered Areas

Vitest only covers `.{js,jsx}` source; TypeScript components are **entirely excluded** from the include pattern. The 36.9 % figure measures only JS utilities, not the React component tree.

| Area | Status |
|---|---|
| TypeScript React components (most of `src/`) | NOT MEASURED |
| Route-level auth guards | Not covered |
| Socket.io live-chat integration | Not covered |
| PDF report viewer | Not covered |
| Payment confirmation flow | Not covered |

---

## Evidence Classification

| Claim | Classification |
|---|---|
| File-level coverage numbers | VERIFIED (coverage-summary.json / ai_coverage.json) |
| Root cause analysis for uncovered paths | SOURCE-VERIFIED (read source + test files) |
| Mobile/Web uncovered areas | SOURCE-VERIFIED (test file inventory from Phase 1) |
