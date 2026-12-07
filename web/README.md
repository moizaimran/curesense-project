# CureSense Web Dashboard

The doctor and admin web portal for CureSense.

- **Doctors** review AI-generated patient reports, chat with patients, write prescriptions and manage their availability.
- **Admins** verify doctor registrations, review appointments and payments, and manage staff and settings.

Built with React 19, Vite, Tailwind CSS 4 and Redux Toolkit. Live updates use Socket.io.

## Contents

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Routes](#routes)
- [Authentication flow](#authentication-flow)
- [Live chat and PDFs](#live-chat-and-pdfs)
- [Testing](#testing)
- [Deployment](#deployment)

## Prerequisites

- Node.js 20 LTS or newer
- The [backend](../backend/README.md) running locally (default `http://localhost:5000`), or a deployed backend URL

## Setup

```bash
cp .env.example .env.local     # optional: only needed to change the API URL or enable Google sign-in
npm install
npm run dev                    # http://localhost:5173 (or the next free port)
```

The first admin account is created in the backend with `node scripts/seed-admin.js`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests (runs once) |
| `npm run test:watch` | Vitest in watch mode |
| `npx playwright test` | End-to-end tests (see [Testing](#testing)) |

## Configuration

Settings live in `.env.local`, which git ignores. The template is [`.env.example`](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL |
| `VITE_GOOGLE_CLIENT_ID` | _(empty)_ | Google OAuth web client ID; when empty, the Google button is hidden |

`VITE_*` values are built into the JavaScript bundle and anyone can read them, so never put a secret here.

For Google sign-in, the web client in Google Cloud Console must list `http://localhost` and `http://localhost:<dev port>` (and the production domain) as Authorized JavaScript origins.

## Project structure

```
web/
├── e2e/                         Playwright specs (+ helpers/)
├── public/                      Static files served as-is
└── src/
    ├── main.jsx                 Entry point: restores the session from the refresh cookie, then renders
    ├── app/store.js             Redux store
    ├── routes/AppRouter.jsx     Every route, declared in one place
    ├── layouts/
    │   ├── DashboardLayout.jsx  Doctor shell (sidebar + navbar); blocks unverified doctors
    │   └── AdminLayout.jsx      Admin shell
    ├── pages/
    │   ├── auth/                Login (doctor/admin toggle), DoctorSignup, DoctorVerifyEmail, ForgotPassword
    │   ├── adminAuth/           AdminForgotPassword
    │   ├── admin/               Dashboard, doctors, patients, appointments, reports, admins, settings, profile
    │   ├── Dashboard.jsx        Doctor home
    │   ├── CaseDiagnosis.jsx    Case page: AI report, chat, feedback, prescription, complete / cancel
    │   ├── Availability.jsx     Doctor online hours and days off
    │   ├── Landing.jsx          Public landing page (/welcome)
    │   └── Patients.jsx, Notifications.jsx, Profile.jsx
    ├── components/
    │   ├── CaseDiagnosis/       Pieces of the case page (QueryPanel chat, PrescriptionModal, …)
    │   ├── Dashboard/           Summary cards and charts
    │   ├── Navbar/              Doctor navbar, notification bell, profile menu
    │   ├── Notification/        Notification list items and dropdown
    │   ├── Patients/, Profile/, settings/
    │   ├── admin/               Admin-only pieces (Appointments/PaymentInfo, Doctors, NavBar, Sidebar, Dashboard)
    │   ├── auth/                AuthLayout, form inputs, Google button
    │   └── common/              Shared UI: Avatar, PageHeader, PdfDownloadButton, StarRating, …
    ├── features/                Redux slices: auth, doctor, admin, patients, notifications
    ├── utils/                   api.js (fetch wrapper + silent refresh), socket.js, payment.js, …
    ├── data/                    Sample data still read by the admin slice (to be replaced by API calls)
    └── __tests__/               Vitest unit tests
```

> Folder names are matched exactly on Linux. Keep an import's letter case the same as the folder's on disk, or the production build fails even though it works on a Mac.

## Routes

| Path | Who | Page |
|---|---|---|
| `/welcome` | public | Landing page |
| `/login` | doctor, admin | Sign-in (Doctor / Admin toggle) |
| `/doctor/signup`, `/doctor/verify-email`, `/doctor/forgot-password` | doctor | Registration and recovery |
| `/admin/forgot-password` | admin | Recovery |
| `/` | doctor | Dashboard |
| `/cases/:appointmentId` | doctor | Case page |
| `/patients`, `/notifications`, `/availability`, `/profile` | doctor | — |
| `/admin` | admin | Dashboard |
| `/admin/doctors`, `/admin/doctors/:id` | admin | Doctor verification and details |
| `/admin/patients`, `/admin/patients/:id` | admin | Patients |
| `/admin/appointments`, `/admin/reports`, `/admin/admins`, `/admin/settings`, `/admin/profile` | admin | — |

## Authentication flow

1. A doctor registers at `/doctor/signup` (CNIC scan and live selfie) and verifies their email. Their status becomes `pending`.
2. An admin approves them at `/admin/doctors`, and the status becomes `verified`. Unapproved doctors can't sign in.
3. Doctors and admins sign in at `/login`.
4. The access token is kept only in memory (Redux), and the refresh token is an httpOnly cookie.
   - On page load, `main.jsx` restores the session from the cookie.
   - `utils/api.js` refreshes the token silently on a 401 and attaches `Authorization: Bearer <token>`.
5. Admins are created by an existing admin on the Manage Admins page (`POST /api/auth/staff`).

## Live chat and PDFs

- The case page chat (`components/CaseDiagnosis/QueryPanel.jsx`) updates live over Socket.io (`utils/socket.js`).
  - New messages, image analysis results, shared scans and "Seen" receipts appear without a refresh.
- The notification bell refreshes on `notification:new`.
- PDF downloads use `components/common/PdfDownloadButton.jsx`. These are the clinical report, patient summary, scan analysis and prescription.
- Prescriptions are written in `PrescriptionModal.jsx`.

## Testing

```bash
npm test                              # Vitest unit tests
npx playwright test                   # E2E, headless; starts Vite automatically
npx playwright test --ui              # E2E, interactive
npx playwright test e2e/auth.spec.ts  # one spec
```

The E2E specs run the real web app in Chromium against a fake backend (`e2e/helpers/backend.ts`), so they need no live backend, database or network. A test can start signed in (`fakeBackend(page, { signedInAs: DOCTOR })`), the way a returning browser restores its session. CI runs them on every pull request that touches `web/`.

| Spec | Coverage |
|---|---|
| `auth.spec.ts` | Sign-in for doctor and admin, wrong password, role mismatch, pending/rejected doctor, session restore on reload, route guards |
| `signup.spec.ts` | Labelled registration form, CNIC scan fills the names, unreadable CNIC, locked "Create Account" until CNIC + selfie, link back |
| `forgot-password.spec.ts` | Reset request + confirmation, server error, back link, admin variant |
| `availability.spec.ts` | Online hours with a patient limit, invalid times, day off, other days kept |
| `doctor-case.spec.ts` | Dashboard → case page with the AI report, message the patient, mark complete (and cancel) |
| `admin.spec.ts` | Appointment queue approve / reject with reason, payment gating, verify card payment; approve / reject a new doctor |
| `accessibility.spec.ts` | axe (WCAG 2.1 AA) on 6 pages: no violations, colour contrast held at or below today's count |

The live-selfie step of signup needs a camera, so it's covered by the manual test checklist.

### Full-system tests (real backend)

```bash
npx playwright test -c playwright.system.config.ts
```

These start the **real backend**, with an in-memory MongoDB and seeded data (`backend/scripts/e2e-system-server.js`, API on port 5055), and the web app on port 5174. Then they play a whole consultation:
1. The admin approves the booking.
2. The doctor reads the real AI report and messages the patient.
3. The patient (through the API, like the mobile app) replies.
4. The reply appears **live** over Socket.io.
5. The doctor completes the case.

Only the AI is replaced: its report is seeded.

### API contracts

The fake API data in `e2e/helpers/fixtures.ts` is checked against the shared schemas in [`../contracts`](../contracts/README.md) (`src/__tests__/contracts.test.js`). The backend checks its real responses against the same schemas, so a changed response shape fails a test on one side or the other.

## Deployment

The build is a static single-page app:

```bash
VITE_API_URL=https://api.<your-domain> npm run build   # output: dist/
```

- Host `dist/` on any static host or CDN (S3 + CloudFront, Amplify, Netlify …).
- Configure the host to serve `index.html` for unknown paths. Routing happens in the browser, so a refresh on `/admin/doctors` must not return 404.
- Add the web domain to the backend's `CORS_ORIGINS`, and to the Google client's Authorized JavaScript origins.
