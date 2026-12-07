# Stage 7 — Phase 0: Repository Baseline

**Generated:** 2026-12-07  
**Auditor:** Claude Sonnet 4.6  
**Mode:** AUDIT ONLY — no production code, tests, CI, or dependencies modified

---

## Git State

| Item | Value |
|---|---|
| Current branch | `main` |
| Commit SHA | `2216ef2622057f17c718e92dc33e075bfb566a16` |
| Working tree clean? | **NO** — one untracked file: `backend/.VSCodeCounter/` (VS Code metadata, not production code) |
| Ahead of origin? | No — `Your branch is up to date with 'origin/main'` |

### Recent commits (confirms all 6 phases merged)
```
2216ef2 chore(deps): lock AI service package versions from EC2
a7a8542 Merge pull request #31 from moizaimran/fix/accessibility-label-mismatch-v2
3be5d5f fix: set aria-label to match visible text exactly (WCAG 2.5.3)
9f519b9 Merge pull request #11 (dependabot actions/checkout)
2e9bb66 Merge pull request #30 (accessibility fix v1)
```

---

## Repository Structure

```
curesense/
├── ai-service/          # Python Flask — GLiNER, RAG, OpenAI, MedGemma proxy
├── backend/             # Node.js Express — main API
├── contracts/           # Shared JSON schemas (4 files)
├── deploy/              # Docker Compose + deployment docs
├── docs/                # Docs + MANUAL_TEST_CHECKLIST.md
│   └── stage7-audit/    # ← THIS AUDIT OUTPUT (new, untracked)
├── mobile/              # React Native / Expo
└── web/                 # React (Vite) — doctor/admin frontend
```

---

## Test Frameworks Confirmed

| App layer | Framework | Config file |
|---|---|---|
| Backend | Jest | `backend/jest.config.js` |
| Website | Vitest (unit) + Playwright (E2E) | `web/vitest.config.js`, `web/playwright.config.ts` |
| Mobile | Jest | (in `package.json`) |
| AI service | Pytest + pytest-cov | `ai-service/.coveragerc` |

**Note:** Mobile has no separate `jest.config.js` — config is in `package.json`.

---

## CI Workflows

| File | Jobs |
|---|---|
| `.github/workflows/ci.yml` | `backend`, `web`, `system`, `ai`, `mobile`, `security` |
| `.github/dependabot.yml` | Weekly updates for npm (backend, web, mobile), pip (ai-service), GitHub Actions |

---

## Test Directories

| Location | Contents |
|---|---|
| `backend/tests/` | 29 `.test.js` files + helpers |
| `web/src/__tests__/` | 17 `.test.jsx/js` files |
| `web/e2e/` | 7 Playwright `.spec.ts` files + helpers |
| `mobile/__tests__/` | 20 `.test.tsx/ts` files |
| `ai-service/tests/` | 5 pytest files + conftest |
| `contracts/` | 4 JSON schemas |

---

## Previous 6 Phases — All Present ✅

| Artifact | Status |
|---|---|
| `backend/scripts/load-test.js` | PRESENT |
| `docs/MANUAL_TEST_CHECKLIST.md` | PRESENT |
| `ai-service/eval/run_eval.py` | PRESENT |
| `ai-service/requirements.lock.txt` | PRESENT (committed today) |
| `backend/scripts/e2e-system-server.js` | PRESENT |
| `contracts/*.schema.json` | PRESENT (4 schemas) |
| `ai-service/.coveragerc` | PRESENT |

---

## Existing Coverage Reports (HISTORICAL — from today Dec 7)

| Layer | Lines | Branches | Functions | Report generated |
|---|---|---|---|---|
| Backend | **86.42%** (3178/3677) | 70.27% | 85.31% | 2026-12-07 11:06 |
| Website (unit) | **36.93%** (844/2285) | 31.19% | 28.13% | 2026-12-07 11:06 |
| Mobile | **50.04%** (1249/2496) | 44.26% | 44.03% | 2026-12-07 14:13 |
| AI service | No `.coverage` file found — must regenerate | — | — | — |

> EVIDENCE STATUS: Backend, Web, Mobile = **HISTORICAL** (from today's CI run, same commit).  
> AI service = **NOT VERIFIED** — no coverage artifact present locally.

---

## CI Minimum Thresholds (from config)

| Layer | Configured floor |
|---|---|
| Backend | 85% lines |
| Website | 35% lines |
| Mobile | 48% lines |
| AI service | 45% lines |

---

## Summary Table

| Item | Actual result |
|---|---|
| Current branch | `main` |
| Commit SHA | `2216ef2622057f17c718e92dc33e075bfb566a16` |
| Working tree clean? | NO — `backend/.VSCodeCounter/` untracked (VS Code metadata only) |
| Backend test framework | Jest |
| Website test framework | Vitest (unit) + Playwright (E2E) |
| Mobile test framework | Jest |
| AI service test framework | Pytest + pytest-cov |
| Coverage configuration | Jest (backend/mobile), Vitest (web unit), pytest-cov (AI) |
| CI workflow status | 6 jobs: backend, web, system, ai, mobile, security |
| All 6 phases present? | YES |

---

## Phase 0 Verdict

Repository is in a clean, known state. All prior testing infrastructure confirmed present. Coverage reports for backend, web, and mobile are from today (same commit). AI service coverage must be regenerated in Phase 2/3. No production code modified.
