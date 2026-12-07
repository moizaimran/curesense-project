# Phase 3 — Overall Line Coverage per App Layer

**Date**: 2026-12-07  
**Branch**: main @ HEAD  
**Source**: each layer's most recent coverage JSON report + pytest-cov JSON

---

## Coverage by Layer

| Layer | Tool | Statements (cov/total) | Stmt % | Branches % | Functions % | Lines % |
|---|---|---|---|---|---|---|
| Backend | Jest + istanbul | 3 527 / 4 234 | 83.3 % | 70.3 % | 85.7 % | **86.6 %** |
| Web | Vitest + v8 | 940 / 2 719 | 34.6 % | 31.2 % | 28.2 % | **36.9 %** |
| Mobile | Jest + istanbul | 1 414 / 2 911 | 48.6 % | 44.3 % | 44.3 % | **50.0 %** |
| AI service | pytest-cov | 1 016 / 1 987 | 51.1 % | — | — | **~51.1 %** |

### Totals (3 JS layers combined)

| Metric | Covered | Total | % |
|---|---|---|---|
| Statements | 5 881 | 9 864 | 59.6 % |
| Lines | 5 279 | 8 458 | 62.4 % |

### All 4 layers combined (statements)

| Covered | Total | % |
|---|---|---|
| 6 897 | 11 851 | 58.2 % |

---

## Notes and Caveats

- **Backend** is the best-covered layer (86.6 % lines). It has real test failures (see Phase 2) but high coverage of the passing paths.  
- **Web** is the lowest at 36.9 %. The vitest config excludes `src/**/*.{ts,tsx}` from the include pattern — TypeScript source files are not measured. The actual measurable surface is only `.{js,jsx}` files; real coverage of the full web codebase is lower.  
- **Mobile** sits at 50 %. Unit tests cover filter logic, payment, storage, and UI components well but integration flows are untested (no E2E).  
- **AI service** at 51 %. Build scripts (`scripts/build_disease_index.py`), the RAG ingestion pipeline (`glinker/rag/ingestion.py` 0 %), and disease index builder (`scripts/build_disease_index.py` 0 %) pull the number down. Core diagnosis safety and scan analysis modules are well covered.

---

## Coverage Report Timestamps

| Layer | Coverage JSON path |
|---|---|
| Backend | `backend/coverage/coverage-summary.json` |
| Web | `web/coverage/coverage-summary.json` |
| Mobile | `mobile/coverage/coverage-summary.json` |
| AI service | generated at `/tmp/ai_coverage.json` (run-time only, not committed) |

---

## Evidence Classification

| Claim | Classification |
|---|---|
| Backend 86.64 % lines | VERIFIED (coverage-summary.json) |
| Web 36.93 % lines | VERIFIED (coverage-summary.json) |
| Mobile 50.04 % lines | VERIFIED (coverage-summary.json) |
| AI 51.1 % statements | VERIFIED (ai_coverage.json from live pytest run) |
