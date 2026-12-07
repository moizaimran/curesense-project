# Phase 6 — Security & Privacy Audit

**Date**: 2026-12-07  
**Branch**: main @ HEAD  
**Scope**: Code-level review only. Does NOT cover infrastructure, AWS IAM, or network-level controls.

---

## Summary

| Area | Finding | Severity |
|---|---|---|
| CORS | Env-var gated; falls back to open in non-production | MEDIUM |
| Secrets in code | None found — all via `process.env` | PASS |
| Helmet | Applied globally (CSP, nosniff, frame-ancestors) | PASS |
| Rate limiting | Auth, write, email, refresh routes all limited | PASS |
| Input validation | 55 `sanitize`/`validate` usages across routes | PASS |
| JWT | HS256, secret from `JWT_SECRET` env var, throws if unset | PASS |
| Refresh tokens | Stored in MongoDB, TTL-indexed, rotation on use | PASS |
| Patient data isolation | Access checks present in payment/report paths | PASS |
| Doctor data — scan list | Known open issue: doctors can list all patient reports | OPEN |
| npm vulnerabilities | 0 critical, 14 high, 20 moderate | MEDIUM |
| Push notification service | 24 % test coverage — dispatch errors silent | LOW |
| SafePay config | 0 % test coverage — misconfiguration untested | LOW |
| AI service | No auth on internal Flask endpoints (EC2-internal only) | INFO |

---

## Detailed Findings

### 1. CORS Open in Non-production — MEDIUM

```js
// corsOrigins.js
(process.env.NODE_ENV !== "production" && DEV_ORIGIN.test(origin));
```

In any environment where `NODE_ENV` is not exactly `"production"` **and**  
`CORS_ORIGINS` / `FRONTEND_URL` are unset, all origins are permitted.  
This is acceptable on a developer's machine but becomes risky if a staging  
server is deployed without `NODE_ENV=production`.

**Action needed** (before prod): confirm `NODE_ENV=production` is set in  
all non-local deployments, or restrict `CORS_ORIGINS` explicitly.

---

### 2. Doctor Can List All Patient Scan Reports — OPEN

This is a known open issue documented in `memory/project_messaging_scan_privacy.md`.  
The API for listing patient reports does not enforce a `doctorId` filter,  
so a doctor could read reports for patients not assigned to them.

**No test covers this negative case.** The absence of a "doctor cannot see  
unassigned patient" test is a gap in the security test coverage.

---

### 3. npm High-severity Vulnerabilities — MEDIUM

```
critical = 0   high = 14   moderate = 20   low = 0
```

No exploitable criticals. 14 high-severity packages need review.  
Per audit rules these are documented here, not patched.

**Next action**: run `npm audit` and triage the 14 high-severity advisories —  
confirm whether any affect production request paths.

---

### 4. Push Notification Service Untested — LOW

`services/notificationService.js` is at 24 % coverage. The Expo Push  
notification dispatch path is never exercised. A bug here would be silent  
in CI and would only surface as users not receiving notifications.

---

### 5. SafePay SDK Configuration Untested — LOW

`config/safepay.js` is at 0 % coverage. The SDK is initialized with  
env-var API keys. If the keys are wrong or the endpoint URL changes,  
no test would catch it before the first real payment attempt.

---

### 6. No Auth on AI Service Flask Endpoints — INFO

`api/app.py` endpoints (`/interview/turn`, `/analyze/xray`, etc.) have  
no authentication middleware. This is intentional — the AI service runs  
on EC2 behind a security group that only allows traffic from the backend  
EC2 instance. However, there is no test that verifies the security-group  
restriction, and a misconfigured group would expose the AI service publicly.

---

## Privacy Checks

| Check | Result |
|---|---|
| `.env` file not committed | PASS (`.env` in `.gitignore`) |
| Firebase service account not committed | PASS (removed in prior migration) |
| `google-services.json` not committed | PASS (in `.gitignore`) |
| AWS credentials not in code | PASS (all via `process.env`) |
| OpenAI key not in code | PASS (all via `process.env`) |
| HuggingFace token not in code | PASS (all via `process.env`) |
| Patient PII fields | Stored in MongoDB; not logged to console |
| Email service | DEV mode logs link to console only; no real SMTP in tests |
| Scan images | Served via signed S3 URLs (middleware/signMedia.js, 92 % covered) |

---

## Evidence Classification

| Claim | Classification |
|---|---|
| CORS fallback pattern | VERIFIED (source read: corsOrigins.js) |
| Helmet applied globally | VERIFIED (source read: app.js:41) |
| Rate limiters applied | VERIFIED (source read: rateLimiter.js + route files) |
| JWT HS256 + env-secret | VERIFIED (source read: tokenService.js) |
| Refresh token rotation | VERIFIED (source read: authService.js + RefreshToken.js) |
| npm vulnerability counts | VERIFIED (npm audit --json) |
| Doctor scan list open issue | SOURCE-VERIFIED (memory/project_messaging_scan_privacy.md) |
| AI service no auth | VERIFIED (source read: api/app.py) |
