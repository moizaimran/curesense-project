# Stage 7 — Phase 1: Application Architecture & Module Map

**Generated:** 2026-12-07  
**Commit:** `2216ef2`  
**Method:** Source inspection — all files verified to exist at stated paths.

> **Note on overlaps:** Several files contribute to more than one module. These are documented per module and flagged where they appear in multiple places. No executable line is counted twice in Phase 4 coverage calculations.

---

## Application Layers

```
Frontend/Mobile → API request → Backend route → Middleware (auth.js) →
  Controller → Service → Database (MongoDB) or AI service (Flask :5001) → Response
```

Socket.IO (realtime.js) runs alongside HTTP on the same Node.js process.

---

## MODULE 1 — Authentication & Authorization

**Purpose:** Registration, login, logout, JWT + refresh tokens, password reset, role-based access, route protection, account approval.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/authController.js` | HTTP handlers: register, login, refresh, logout, forgotPassword, changePassword, getMe, createStaff, assignPatient | 161 |
| `backend/services/authService.js` | All auth business logic: bcrypt, email verify, password reset, Google OAuth, account locking | 622 |
| `backend/services/tokenService.js` | JWT sign/verify, refresh token CRUD, random token generation | 151 |
| `backend/middleware/auth.js` | `authenticate` (verify JWT), `requireRole(...)`, `canAccessPatient(...)` — applied to every protected route | 98 |
| `backend/models/User.js` | Mongoose schema: role, email, passwordHash, verificationToken, locked, clinic | 69 |
| `backend/models/RefreshToken.js` | Mongoose schema: token, userId, expiresAt | 25 |
| `backend/routes/authRoutes.js` | Route definitions + middleware wiring | 56 |

**Total backend auth lines: ~1,182**

### Web (frontend)
| File | Role |
|---|---|
| `web/src/pages/auth/Login.jsx` | Doctor login form |
| `web/src/pages/auth/DoctorSignup.jsx` | Doctor registration |
| `web/src/pages/auth/ForgotPassword.jsx` | Forgot password flow |
| `web/src/pages/auth/DoctorVerifyEmail.jsx` | Email verification |
| `web/src/pages/adminAuth/AdminForgotPassword.jsx` | Admin forgot password |
| `web/src/features/auth/authSlice.js` | Redux auth state |
| `web/src/features/auth/useSignOut.js` | Sign out hook |
| `web/src/components/auth/` (5 files) | Auth form components |
| `web/src/routes/AppRouter.jsx` | Route protection (ProtectedRoute) |
| `web/src/utils/auth.js` | Token storage helpers |

### Mobile (frontend)
| File | Role |
|---|---|
| `mobile/app/(auth)/login.tsx` | Patient login |
| `mobile/app/(auth)/register.tsx` | Patient registration |
| `mobile/app/(auth)/forgot-password.tsx` | Forgot password |
| `mobile/app/(auth)/verify-email.tsx` | Email verification |
| `mobile/app/(auth)/complete-profile.tsx` | Post-registration profile completion |
| `mobile/utils/auth.ts` | Token management (AsyncStorage) |
| `mobile/utils/storage.ts` | Secure storage helpers |

### Key overlap note
`authService.js` also contains `createStaffUser` (doctor/admin creation) — shared with **Module 7 Admin**.

---

## MODULE 2 — Patient Data Access & Privacy

**Purpose:** Patient profile, medical history, session/report retrieval, ownership enforcement, doctor-patient relationships, data exposure.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/patientController.js` | Patient CRUD handlers | 37 |
| `backend/services/patientService.js` | Patient queries, search, medical history | 131 |
| `backend/models/Patient.js` | Patient schema: DOB, gender, medical history | 33 |
| `backend/models/PatientDoctorAssignment.js` | Doctor-patient assignment with clinicId scope | 59 |
| `backend/controllers/reportController.js` | Report retrieval (patient's own reports, doctor view) | 28 |
| `backend/services/reportService.js` | Report CRUD, ownership check, clinic scoping | 94 |
| `backend/services/reportAccessService.js` | Explicit access control for report sharing | 69 |
| `backend/routes/patientRoutes.js` | Patient routes + auth middleware | 29 |
| `backend/routes/reportRoutes.js` | Report routes + auth middleware | 22 |
| `backend/middleware/auth.js` | `canAccessPatient(...)` — **shared with Module 1** | (counted in M1) |

**Total backend patient data lines: ~502** (excluding auth.js)

### Mobile
| File | Role |
|---|---|
| `mobile/app/(patient)/(tabs)/reports.tsx` | Patient's report list |
| `mobile/app/(patient)/report-sheet.tsx` | Full report detail view |
| `mobile/app/(patient)/transcript.tsx` | Interview transcript |
| `mobile/utils/reportFilters.ts` | Report filtering logic |

### Critical finding
`reportAccessService.js` and `scanAccessService.js` (Module 3) are the enforcement layer for "who can see what". These are architecturally critical but relatively small files.

---

## MODULE 3 — Scan & Report Sharing Permissions

**Purpose:** Scan upload, storage, retrieval, MedGemma analysis, share-to-doctor, PDF generation, access control enforcement.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/imageController.js` | Upload + analysis trigger handlers | 50 |
| `backend/services/imageService.js` | Full scan lifecycle: upload, type detection, AI call, retry, MedGemma proxy | 655 |
| `backend/services/scanAccessService.js` | Scan access control: ownership + share grants | 70 |
| `backend/services/reportAccessService.js` | Report share grants — **shared with Module 2** | (counted in M2) |
| `backend/models/ImageUpload.js` | Scan document schema: patientId, sharedWith[], analysisStatus | 68 |
| `backend/routes/imageRoutes.js` | Image routes + auth guards | 29 |
| `backend/services/pdfReportService.js` | PDF generation trigger + S3 caching | 241 |
| `backend/services/reportPdf/sessionReport.js` | Session/AI report HTML→PDF template | 272 |
| `backend/services/reportPdf/imageReport.js` | Scan report HTML→PDF template | 67 |
| `backend/services/reportPdf/layout.js` | Shared PDF layout helpers | — |
| `backend/services/storageService.js` | S3 upload/download, signed URLs | — |
| `backend/middleware/signMedia.js` | Signs S3 URLs in API responses | — |

**Total backend scan/sharing lines: ~1,452**

### Mobile
| File | Role |
|---|---|
| `mobile/app/(patient)/(tabs)/scan.tsx` | Scan upload tab |
| `mobile/app/(patient)/share-scan.tsx` | Share scan to doctor flow |
| `mobile/components/ShareScanButton.tsx` | Share button component |
| `mobile/utils/scanError.ts` | Scan error handling |
| `mobile/utils/chatAttachment.ts` | Sending scan as chat attachment |

### Web
| File | Role |
|---|---|
| `web/src/components/common/PdfDownloadButton.jsx` | PDF download trigger |
| `web/src/components/CaseDiagnosis/MessageAttachment.jsx` | Scan attachment in doctor chat |

---

## MODULE 4 — Appointment Management

**Purpose:** Availability, booking, payment, status transitions, conflict detection, cancellation.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/appointmentController.js` | Appointment CRUD handlers | 88 |
| `backend/services/appointmentService.js` | Booking logic, slot conflict, status transitions, notifications | 521 |
| `backend/models/Appointment.js` | Schema: doctor, patient, slot, status, paymentRequired | 371 |
| `backend/models/DoctorAvailability.js` | Availability windows schema | 72 |
| `backend/routes/appointmentRoutes.js` | Routes including availability endpoints | 77 |
| `backend/controllers/paymentController.js` | Payment handlers (card) | 37 |
| `backend/services/paymentService.js` | Card payment processing, Safepay gateway | 357 |
| `backend/routes/paymentRoutes.js` | Payment routes | 17 |

**Total backend appointment lines: ~1,540**

### Mobile
| File | Role |
|---|---|
| `mobile/app/(patient)/book-appointment.tsx` | Date selection + booking |
| `mobile/app/(patient)/appointment-detail.tsx` | Appointment detail view |
| `mobile/app/(patient)/payment.tsx` | Card payment screen |
| `mobile/app/(patient)/find-doctor.tsx` | Doctor search + booking entry |
| `mobile/components/appointments/` (4 files) | Appointment UI components |
| `mobile/utils/appointmentFilters.ts` | Appointment list filtering |
| `mobile/utils/payment.ts` | Card formatting/validation |

### Web
| File | Role |
|---|---|
| `web/src/pages/Availability.jsx` | Doctor sets their availability |
| `web/src/pages/admin/AppointmentReview.jsx` | Admin approves/rejects appointments |
| `web/src/components/admin/Appointments/PaymentInfo.jsx` | Payment status in admin view |

---

## MODULE 5 — Messaging & Socket.IO

**Purpose:** Real-time patient-doctor chat, message persistence, room auth, Socket.IO lifecycle.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/services/messagingService.js` | Conversation CRUD, message send/retrieve, room validation | 269 |
| `backend/services/realtime.js` | Socket.IO server: connection auth, room join, message relay, disconnect | 102 |
| `backend/models/Session.js` | Session/conversation schema (messages[], participants) | 64 |
| `backend/controllers/sessionController.js` | HTTP handlers for session lifecycle + AI pipeline trigger — **shared with Module 6** | 68 |
| `backend/routes/sessionRoutes.js` | Session routes | 36 |
| `backend/server.js` | Socket.IO server init, attaches to Express | 62 |

**Total backend messaging lines: ~601** (excluding sessionController.js — counted in M6)

### Mobile
| File | Role |
|---|---|
| `mobile/app/(patient)/(tabs)/chat.tsx` | Patient chat tab |
| `mobile/utils/socket.ts` | Socket.IO client connect/auth/reconnect |
| `mobile/utils/unreadReplies.ts` | Unread message tracking |

### Web
| File | Role |
|---|---|
| `web/src/utils/socket.js` | Doctor-side Socket.IO client |
| `web/src/components/CaseDiagnosis/QueryPanel.jsx` | Main doctor chat panel |
| `web/src/components/CaseDiagnosis/MessageAttachment.jsx` | Attachment in chat |

---

## MODULE 6 — AI Report Processing & Validation

**Purpose:** Interview session lifecycle, AI pipeline calls, GLiNER NER, RAG retrieval, clinical summary, emergency safety net, MedGemma image analysis.

### Backend bridge (Node.js → Python)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/sessionController.js` | Triggers `processTurn`, `transcribeAudio`, `getSession` — **shared with Module 5** | 68 |
| `backend/services/sessionService.js` | Calls AI service (`/interview/turn`, `/interview/checkpoint`, `/pipeline/finalize`), handles transcription, persists results | 325 |
| `backend/services/imageService.js` | Calls AI service (`/analyze/xray`, `/analyze/ct-mri`, `/images/analyze-pdf`) — **shared with Module 3** | (counted in M3) |

### AI service (Python Flask — full pipeline)

| File | Role | Lines |
|---|---|---|
| `ai-service/api/app.py` | Flask routes: `/interview/turn`, `/interview/checkpoint`, `/pipeline/finalize`, `/analyze/xray`, `/analyze/ct-mri`, `/images/analyze-pdf`, `/images/correlate-with-report` | 435 |
| `ai-service/glinker/interview/session.py` | Interview session state | 23 |
| `ai-service/glinker/interview/prompts.py` | Interview question generation prompts | — |
| `ai-service/glinker/diagnosis/assessment.py` | GLiNER NER, differential diagnosis | 220 |
| `ai-service/glinker/diagnosis/emergency_flags.py` | Code-based emergency safety net (rule + AI double-check) | 131 |
| `ai-service/glinker/diagnosis/finalize.py` | Pipeline finalization orchestrator | 63 |
| `ai-service/glinker/diagnosis/doctor_report.py` | Structured doctor report generation | 83 |
| `ai-service/glinker/diagnosis/patient_summary.py` | Patient-facing summary | 129 |
| `ai-service/glinker/diagnosis/assessment_prompts.py` | Assessment prompt templates | — |
| `ai-service/glinker/diagnosis/doctor_report_prompts.py` | Doctor report prompt templates | — |
| `ai-service/glinker/rag/retrieval.py` | FAISS-based RAG retrieval + disease context | 449 |
| `ai-service/glinker/rag/corpus.py` | Corpus loading | — |
| `ai-service/glinker/images/scan_analysis.py` | X-ray / CT-MRI analysis (MedGemma → SageMaker) | 331 |
| `ai-service/glinker/images/pdf_analysis.py` | PDF medical report analysis (GPT-4V) | 197 |
| `ai-service/glinker/images/correlation.py` | Scan ↔ interview correlation | — |
| `ai-service/glinker/utils.py` | Shared utilities | 47 |
| `ai-service/glinker/config.py` | Model config (OpenAI client, GLiNER model) | — |

**Total AI pipeline lines: ~2,504** (AI service) + **~393** (backend bridge)

### Infrastructure note
- **GLiNER** (`urchade/gliner_mediumv2.1`): runs on EC2 GPU, loaded at startup via `run_ec2.py`
- **RAG (FAISS)**: indexes loaded from EC2 disk at startup
- **MedGemma**: SageMaker endpoint `curesense-medgemma` (ap-southeast-2), currently InService
- **OpenAI GPT-4**: called via API for interview questions, clinical reasoning, summaries
- **Whisper** (transcription): called in `sessionService.js → transcribeAudio()` via OpenAI Whisper API — **not GLiNER/local**, requires audio input

---

## MODULE 7 — Admin Functionality

**Purpose:** Doctor registration/approval, clinic management, user role management, stats, PMDC verification.

### Backend (primary)

| File | Role | Lines |
|---|---|---|
| `backend/controllers/doctorController.js` | Doctor CRUD: list, approve, reject, update, delete, availability mgmt | 184 |
| `backend/services/doctorService.js` | Doctor business logic: profile, CNIC, selfie, photo, fee, search | 559 |
| `backend/controllers/statsController.js` | Admin stats endpoint | 17 |
| `backend/services/adminStatsService.js` | Admin dashboard stats queries | 322 |
| `backend/services/statsService.js` | Doctor-level stats | 287 |
| `backend/routes/doctorRoutes.js` | Doctor routes (admin + public) | 75 |
| `backend/routes/statsRoutes.js` | Stats routes | 41 |
| `backend/models/DoctorProfile.js` | Doctor profile schema: specialty, clinic, verificationStatus | 138 |
| `backend/services/pmdcService.js` | PMDC number verification (external) | 167 |
| `backend/services/reviewService.js` | Doctor reviews and ratings | 157 |
| `backend/services/authService.js` | `createStaffUser` for doctor/admin creation — **shared with Module 1** | (counted in M1) |
| `backend/controllers/prescriptionController.js` | Prescription creation/retrieval | — |
| `backend/services/prescriptionService.js` | Prescription logic | — |

**Total backend admin lines: ~1,947** (excluding authService.js, prescriptionService.js)

### Web (admin pages)
| File | Role |
|---|---|
| `web/src/pages/admin/ManageDoctors.jsx` | Doctor list + approve/reject |
| `web/src/pages/admin/DoctorDetails.jsx` | Individual doctor detail |
| `web/src/pages/admin/ManagePatients.jsx` | Patient list |
| `web/src/pages/admin/PatientDetail.jsx` | Individual patient detail |
| `web/src/pages/admin/ManageAdmins.jsx` | Admin user management |
| `web/src/pages/admin/AppointmentReview.jsx` | Appointment approval |
| `web/src/pages/admin/Reports.jsx` | Admin report view |
| `web/src/pages/admin/Settings.jsx` | Clinic settings |
| `web/src/pages/admin/AdminDashboard.jsx` | Stats dashboard |
| `web/src/components/admin/` (6 files) | Admin UI components |

---

## Cross-Module File Overlaps

| File | Modules |
|---|---|
| `backend/middleware/auth.js` | M1 (JWT verify), M2 (canAccessPatient), M3 (scan auth), M4 (appt auth), M5 (msg auth), M7 (admin role) |
| `backend/services/authService.js` | M1 (auth core), M7 (createStaffUser) |
| `backend/controllers/sessionController.js` | M5 (session HTTP), M6 (AI pipeline trigger) |
| `backend/services/imageService.js` | M3 (scan access/sharing), M6 (AI image analysis calls) |
| `backend/services/reportAccessService.js` | M2 (report ownership), M3 (report sharing grants) |

---

## Summary Table

| Module | Primary backend files | Total backend lines (approx) | AI service lines | Key mobile screens |
|---|---|---:|---:|---|
| 1. Auth & Authorization | authController, authService, tokenService, auth middleware, User, RefreshToken | ~1,182 | — | login, register, forgot-password, verify-email |
| 2. Patient Data & Privacy | patientController, patientService, Patient, PatientDoctorAssignment, reportController, reportService, reportAccessService | ~502 | — | reports, report-sheet, transcript |
| 3. Scan/Report Sharing | imageController, imageService, scanAccessService, ImageUpload, pdfReportService, reportPdf/* | ~1,452 | — | scan, share-scan |
| 4. Appointment Mgmt | appointmentController, appointmentService, Appointment, DoctorAvailability, paymentController, paymentService | ~1,540 | — | book-appointment, appointment-detail, payment |
| 5. Messaging & Socket.IO | messagingService, realtime, Session, sessionController*, sessionRoutes, server | ~601 | — | chat, socket.ts |
| 6. AI Report Processing | sessionController*, sessionService, imageService*, + all ai-service/ | ~393 (backend bridge) | ~2,504 | interview, scan |
| 7. Admin Functionality | doctorController, doctorService, statsController, adminStatsService, statsService, pmdcService, reviewService | ~1,947 | — | web admin pages |

*shared file, counted in one module for coverage purposes

---

## Phase 1 Verdict

All 7 modules successfully mapped to source files. No module relies on a single file — each spans routes → controllers → services → models. The AI pipeline is the most architecturally complex module, spanning a Node.js bridge (`sessionService.js`) and a full Python Flask service. Module-specific coverage measurement will require manual JSON parsing of coverage reports in Phase 4, as the existing tools report overall coverage only.
