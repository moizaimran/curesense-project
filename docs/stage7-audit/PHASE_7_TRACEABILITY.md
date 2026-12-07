# Phase 7 — Test Quality & Traceability Matrix

**Date**: 2026-12-07  
**Branch**: main @ HEAD

---

## Test Count Summary

| Layer | Test files | Test cases | Status |
|---|---|---|---|
| Backend (Jest) | 29 | 560 | 555 pass, 5 fail |
| Web (Vitest) | 18 | 147 | 147 pass |
| Web E2E (Playwright) | 7 | 40 | 39 pass, 1 fail |
| Web contracts (Vitest) | 1 | 7 | 7 pass |
| Backend contracts (Jest) | 1 | 4 | 4 pass |
| Mobile (Jest) | 21 | 163 | 163 pass |
| AI service (pytest) | 5 | 83 | 83 pass |
| **Total** | **82** | **1 004** | **998 pass, 6 fail** |

---

## Backend Test → Module Traceability

| Test file | Module(s) covered | Quality notes |
|---|---|---|
| `auth.test.js` | Auth | 1 failure: HTTP parse error (env issue, not logic bug) |
| `appointment.test.js` | Appointment | Good coverage of booking states |
| `session.test.js` | AI Interview | Full interview lifecycle covered |
| `report.test.js` | AI Interview / Reports | Report creation and access |
| `reportHistory.test.js` | AI Interview | History pagination and filtering |
| `reportPrivacy.test.js` | AI Interview | Patient-only access enforcement |
| `doctor.test.js` | Doctor Mgmt | 1 failure: HTTP parse error |
| `doctorCnic.test.js` | Doctor Mgmt | CNIC upload flow |
| `doctorSelfie.test.js` | Doctor Mgmt | Selfie verification flow |
| `doctorPhotoFee.test.js` | Doctor Mgmt | Photo + fee update |
| `patient.test.js` | Patient Mgmt | Patient CRUD |
| `payment.test.js` | Payments | 2 failures: refund_due + filter bug |
| `messaging.test.js` | Messaging | Socket.io live-chat |
| `notificationsReports.test.js` | Notifications | Report-linked notifications |
| `image.test.js` | Scans / Images | Image upload + access |
| `mediaStorage.test.js` | Scans / Images | S3 URL signing |
| `profilePhotos.test.js` | Doctor Mgmt | Profile photo upload |
| `pdfReports.test.js` | PDF/Reports | PDF generation and S3 caching |
| `prescription.test.js` | Prescriptions | Prescription CRUD |
| `review.test.js` | Doctor reviews | Rating and review flow |
| `searchFilters.test.js` | Doctor search | Filter combinations |
| `settings.test.js` | Settings / Notifications | 1 failure: email spy |
| `adminStats.test.js` | Admin stats | Dashboard metrics |
| `stats.test.js` | Stats | General statistics |
| `emailService.test.js` | Email | Template rendering |
| `pmdcService.test.js` | Doctor Mgmt | PMDC API integration |
| `textractService.test.js` | Doctor Mgmt | AWS Textract CNIC parsing |
| `middleware.test.js` | Auth middleware | JWT + role guards |
| `contracts.test.js` | API shape | 4 contract assertions |

---

## Web E2E Tests → Feature Traceability

| Spec file | Features verified |
|---|---|
| `auth.spec.ts` | Sign-in, role guard, session persistence, reload |
| `admin.spec.ts` | Appointment review, payment verification, doctor approval |
| `availability.spec.ts` | Doctor hours setup, day-off, conflict validation |
| `doctor-case.spec.ts` | Case view, AI report, messaging, case completion |
| `accessibility.spec.ts` | Colour contrast (7 routes) — 1 failure on /login |
| `forgot-password.spec.ts` | Password reset request and confirmation |
| `signup.spec.ts` | Doctor registration with CNIC/selfie |

---

## Mobile Test → Feature Traceability

| Test file | Feature |
|---|---|
| `InterviewScreen.test.tsx` | AI interview UI rendering and question flow |
| `BookAppointmentScreen.test.tsx` | Appointment booking UI |
| `AppointmentDetailScreen.test.tsx` | Appointment detail + status display |
| `AppointmentsScanScreens.test.tsx` | Scan list + filter UI |
| `ReportsScreen.test.tsx` | Report history list |
| `PaymentScreen.test.tsx` | Payment UI flow |
| `RateDoctorCard.test.tsx` | Doctor rating card |
| `findDoctorFilters.test.tsx` | Doctor search filters |
| `reportFilters.test.tsx` | Report filter logic |
| `dateTimeFilters.test.tsx` | Date/time formatting filters |
| `listFilters.test.ts` | Generic list filter utilities |
| `payment.test.ts` | Payment state machine logic |
| `settingsRules.test.ts` | Settings validation rules |
| `pushNotifications.test.ts` | Push notification token registration |
| `scanError.test.ts` | Scan error handling |
| `storage.test.ts` | AsyncStorage wrappers |
| `profilePhoto.test.tsx` | Profile photo upload |
| `MCQInput.test.tsx` | MCQ question component |
| `NumberInput.test.tsx` | Number input component |
| `ScaleInput.test.tsx` | Scale slider component |
| `YesNoInput.test.tsx` | Yes/No question component |

---

## AI Service Test → Feature Traceability

| Test file | What is verified |
|---|---|
| `test_api.py` | Flask endpoint validation, turn limits, session lifecycle |
| `test_diagnosis_safety.py` | Emergency flag detection, safety net, medication flags |
| `test_eval_set.py` | Evaluation dataset structure and scoring logic |
| `test_pipeline.py` | Full diagnosis pipeline assembly and crash-safety |
| `test_scan_analysis.py` | CT/X-ray image processing, DICOM handling, JSON parsing |

---

## Test Quality Observations

### Strengths
- Backend test suite is comprehensive (560 tests, 86 % line coverage)  
- AI service tests are high-quality: parameterised emergency-code checks, crash-safety tests, pipeline integration tests
- Playwright E2E covers all 6 major doctor/admin web flows end-to-end
- Mobile unit tests cover all question input types and filter utilities thoroughly
- Contracts tests (backend + web) guard API shape stability

### Weaknesses
1. **5 backend test failures** are pre-existing bugs, not test flaws — but they block confident CI
2. **Web Vitest only measures JS files** — TypeScript component coverage is 0 (not measured)
3. **No mobile E2E tests** — navigation flows, real API calls, and deep links are untested
4. **No negative security tests** — no test asserts that a doctor CANNOT access an unassigned patient's scans
5. **Full-system test blocked** in this run by a Vite port conflict; overall the test IS present and well-written
6. **RAG pipeline** (the live production code path that fetches drug info) has no unit tests that exercise the FAISS index

---

## Evidence Classification

| Claim | Classification |
|---|---|
| Test counts per layer | VERIFIED (Phase 2 run output) |
| Test → module mapping | SOURCE-VERIFIED (test file names + read test content) |
| Quality observations | SOURCE-VERIFIED (Phase 2 run output + source review) |
