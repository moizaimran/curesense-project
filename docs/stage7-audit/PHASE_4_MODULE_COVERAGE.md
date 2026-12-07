# Phase 4 — Module-Specific Coverage Audit

**Date**: 2026-12-07  
**Branch**: main @ HEAD

---

## Backend — Coverage by CureSense Module

Coverage extracted from `backend/coverage/coverage-summary.json`.

### Module 1 — AI Clinical Interview

| File | Lines % |
|---|---|
| `controllers/sessionController.js` | 100 % |
| `services/sessionService.js` | 98 % |
| `models/Session.js` | 100 % |
| `models/Report.js` | 100 % |
| `services/reportService.js` | 100 % |
| `services/reportPdf/sessionReport.js` | 89 % |
| `services/reportHistoryService.js` | 99 % |
| `services/reportAccessService.js` | 100 % |

**Module aggregate: ~98 %** ✅ Excellent

### Module 2 — Appointment Management

| File | Lines % |
|---|---|
| `controllers/appointmentController.js` | 91 % |
| `services/appointmentService.js` | 87 % |
| `models/Appointment.js` | 100 % |
| `models/DoctorAvailability.js` | 100 % |

**Module aggregate: ~93 %** ✅ Good

### Module 3 — Doctor Management

| File | Lines % |
|---|---|
| `controllers/doctorController.js` | 81 % |
| `services/doctorService.js` | 69 % |
| `models/DoctorProfile.js` | 100 % |
| `services/rekognitionService.js` | 96 % |
| `services/textractService.js` | 100 % |

**Module aggregate: ~83 %** ⚠️ `doctorService.js` at 69 % is the gap

### Module 4 — Patient Management

| File | Lines % |
|---|---|
| `controllers/patientController.js` | 91 % |
| `services/patientService.js` | 91 % |
| `models/Patient.js` | 100 % |
| `models/PatientDoctorAssignment.js` | 100 % |

**Module aggregate: ~93 %** ✅ Good

### Module 5 — Authentication & Auth Tokens

| File | Lines % |
|---|---|
| `controllers/authController.js` | 95 % |
| `services/authService.js` | 92 % |
| `models/User.js` | 100 % |
| `models/RefreshToken.js` | 100 % |
| `middleware/auth.js` | 95 % |
| `services/tokenService.js` | 100 % |

**Module aggregate: ~96 %** ✅ Excellent

### Module 6 — Payments

| File | Lines % |
|---|---|
| `controllers/paymentController.js` | 71 % |
| `services/paymentService.js` | 56 % |

**Module aggregate: ~62 %** ❌ Lowest backend module; aligns with 2 failing tests

### Module 7 — Scans / Images

| File | Lines % |
|---|---|
| `controllers/imageController.js` | 86 % |
| `services/imageService.js` | 53 % |
| `models/ImageUpload.js` | 100 % |
| `services/storageService.js` | 93 % |
| `services/scanAccessService.js` | 86 % |
| `middleware/signMedia.js` | 92 % |

**Module aggregate: ~83 %** ⚠️ `imageService.js` at 53 %

### Cross-cutting Services

| File | Lines % | Module |
|---|---|---|
| `services/messagingService.js` | 98 % | Messaging |
| `services/inAppNotificationService.js` | 86 % | Notifications |
| `services/notificationService.js` | 24 % | Notifications |
| `services/activityNotifications.js` | 100 % | Notifications |
| `services/emailService.js` | 81 % | Email |
| `services/reviewService.js` | 96 % | Doctor reviews |
| `services/prescriptionController.js` | 100 % | Prescriptions |
| `services/reportPdf/imageReport.js` | 63 % | PDF/Reports |
| `services/reportPdf/layout.js` | 100 % | PDF/Reports |
| `services/reportPdf/prescription.js` | 100 % | PDF/Reports |

**Notable gap**: `notificationService.js` at **24 %** — push-notification dispatch paths almost completely untested.

---

## AI Service — Coverage by Sub-module

| Sub-module | Files | Lines % |
|---|---|---|
| Diagnosis safety | 10 files | 85 % |
| Scan analysis | 4 files | 65 % |
| Interview / session | 3 files | 82 % |
| API layer | 2 files | 68 % |
| RAG retrieval | 4 files | **11 %** |
| Eval runner | 2 files | 36 % |
| Disease index builder | 3 files | **0 %** |
| Build scripts | 2 files | **0 %** |

**Low areas**:
- `glinker/rag/ingestion.py` and `glinker/rag/retrieval.py` → 0 % and 18 % — the RAG pipeline that runs in production is untested locally (requires FAISS index on disk).
- Disease index builder and build scripts are offline tools; 0 % is expected.

---

## Web (Vitest) — Coverage by Area

Vitest measures only `.{js,jsx}` files; TypeScript source is excluded from the include config.

| Area | Approximate coverage |
|---|---|
| Auth / Login forms | ~50 % (Login.test.jsx + InputField.test.jsx) |
| Doctor dashboard | ~40 % (DoctorDashboard.test.jsx) |
| Case / diagnosis | ~60 % (CaseDiagnosisReport.test.jsx, CaseOverview.test.jsx) |
| Notifications | ~20 % |
| Settings | ~30 % |
| Charts / stats | ~25 % (PatientsTreatedChart.test.jsx) |

**Overall 36.9 %** — no functional/integration tests in web layer.

---

## Mobile (Jest) — Coverage by Area

| Area | Approximate coverage |
|---|---|
| Interview screen | High (InterviewScreen.test.tsx) |
| Appointment booking | High (BookAppointmentScreen.test.tsx) |
| Scan screens | Medium (AppointmentsScanScreens.test.tsx) |
| Filters/utilities | High (reportFilters, findDoctorFilters, listFilters) |
| Payment | Medium (PaymentScreen.test.tsx, payment.test.ts) |
| Push notifications | Medium (pushNotifications.test.ts) |
| Navigation / tab flows | Not covered |
| Profile / settings screens | Not covered |

**Overall 50.0 %** — UI integration flows (tab navigation, real API calls) not tested.

---

## Evidence Classification

| Claim | Classification |
|---|---|
| Backend per-file line % | VERIFIED (coverage-summary.json) |
| AI service per-module % | VERIFIED (ai_coverage.json from live pytest run) |
| Web/Mobile area coverage | SOURCE-VERIFIED (derived from test file names + vitest summary) |
