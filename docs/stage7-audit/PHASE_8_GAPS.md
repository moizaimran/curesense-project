# Phase 8 — Target vs Current Coverage Gaps

**Date**: 2026-12-07  
**Branch**: main @ HEAD

---

## Configured Coverage Thresholds vs Actual

### Backend (Jest)

| Metric | Target (jest.config.js) | Actual | Gap |
|---|---|---|---|
| Statements | 82 % | 83.3 % | +1.3 % ✅ |
| Branches | 69 % | 70.3 % | +1.3 % ✅ |
| Functions | 84 % | 85.7 % | +1.7 % ✅ |
| Lines | 85 % | 86.6 % | +1.6 % ✅ |

**Status**: All thresholds pass. Margin is thin (+1–2 %) — adding code without  
adding tests would breach the floor.

### Web (Vitest)

| Metric | Target (vitest.config.js) | Actual | Gap |
|---|---|---|---|
| Statements | 33 % | 34.6 % | +1.6 % ✅ |
| Branches | 30 % | 31.2 % | +1.2 % ✅ |
| Functions | 27 % | 28.2 % | +1.2 % ✅ |
| Lines | 35 % | 36.9 % | +1.9 % ✅ |

**Status**: All thresholds pass. Thresholds are very low because Vitest only  
measures `.{js,jsx}` files; the TypeScript component surface (~60 % of web  
source) is entirely excluded. The effective coverage of the full web codebase  
is significantly lower than 36.9 %.

### Mobile (Jest)

| Metric | Target | Actual | Gap |
|---|---|---|---|
| Lines | **Not configured** | 50 % | — |

**Status**: No coverage threshold enforced for mobile. Any amount of test  
deletion would go undetected by CI.

### AI Service (pytest-cov)

| Metric | Target | Actual | Gap |
|---|---|---|---|
| Statements | **Not configured** | 51 % | — |

**Status**: No coverage threshold. pytest-cov is run but fail_under is not set  
in `.coveragerc`.

---

## Aspirational Targets (Recommended — not yet configured)

The following targets reflect a reasonable production-ready posture for a  
healthcare product:

| Layer | Metric | Current | Recommended Target | Priority |
|---|---|---|---|---|
| Backend | Lines | 86.6 % | ≥ 90 % | Medium |
| Backend | Branches | 70.3 % | ≥ 80 % | High — many payment/notification branches untested |
| Web | Lines | 36.9 % | ≥ 60 % | High — TypeScript components need tests |
| Mobile | Lines | 50.0 % | ≥ 65 % | High — navigation and API error flows |
| AI service | Statements | 51.0 % | ≥ 70 % | Medium — RAG pipeline is the gap |

---

## Largest Individual Gaps (Delta to reach aspirational)

| File / Module | Current | Target | Tests needed |
|---|---|---|---|
| `services/notificationService.js` | 24 % | 80 % | Push notification dispatch tests |
| `services/paymentService.js` | 56 % | 85 % | Fix 2 existing failures + refund/void paths |
| `services/imageService.js` | 53 % | 80 % | DICOM error paths, failed S3 upload |
| `services/doctorService.js` | 69 % | 85 % | Registration rollback, image-move failure |
| Web TypeScript components | 0 % (not measured) | 50 % | Add Vitest include for `.{ts,tsx}` |
| `glinker/rag/retrieval.py` | 18 % | 60 % | Mock FAISS index + retrieval unit tests |
| `glinker/images/pdf_analysis.py` | 22 % | 60 % | Mock model calls for PDF analysis |
| Mobile navigation/flows | 0 % | 50 % | Add Detox or similar E2E tests |

---

## CI Enforcement Gaps

| Layer | Coverage CI gate | Status |
|---|---|---|
| Backend | ✅ Jest coverageThreshold | Configured and enforced |
| Web | ✅ Vitest thresholds | Configured but measures only JS files |
| Mobile | ❌ No threshold | No gate — any regression is invisible |
| AI service | ❌ No fail_under | No gate — coverage decline is invisible |

---

## Evidence Classification

| Claim | Classification |
|---|---|
| Backend threshold values | VERIFIED (jest.config.js) |
| Web threshold values | VERIFIED (vitest.config.js) |
| Mobile no threshold | VERIFIED (jest.config.js: no coverageThreshold key) |
| AI no fail_under | VERIFIED (.coveragerc: no fail_under directive) |
| Actual coverage numbers | VERIFIED (Phase 2/3 run output) |
