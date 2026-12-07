# CureSense Backend

Express + MongoDB API for the CureSense web portal (doctors and admins) and the mobile app (patients).
One HTTP server serves both the REST API and Socket.io, which powers the live consultation chat.

## Contents

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [API overview](#api-overview)
- [How things work](#how-things-work)
- [Testing](#testing)
- [Deployment checklist](#deployment-checklist)
- [Troubleshooting](#troubleshooting)

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20 LTS or newer | Developed on Node 26 |
| MongoDB | Atlas cluster | The connection string goes in `.env` |
| AWS account | — | Private S3 bucket and Rekognition, using the `curesense-backend` IAM user |
| ngrok | any | Lets phones and email links reach your laptop during development |

## Setup

```bash
cp .env.example .env        # fill in the values (see Configuration)
npm install
npm run setup:pdf           # once per machine: downloads the Chrome used for PDFs
node scripts/seed-admin.js  # first time only: creates the first admin account
npm run dev                 # http://localhost:5000, check http://localhost:5000/health
```

Phones and email links need a public URL. Run ngrok next to the server and put the URL in `PUBLIC_API_URL`:

```bash
ngrok http 5000 --domain=<your-ngrok-domain>
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server with nodemon (restarts when a file changes) |
| `npm start` | Starts the server with plain `node` (use this in production) |
| `npm test` | Runs Jest. Uses an in-memory MongoDB; S3 and Chrome are mocked |
| `npm run setup:pdf` | Installs the Chrome that Puppeteer uses to render PDFs |
| `node scripts/seed-admin.js` | Creates the first admin account |
| `node scripts/set-password.js <email> <password>` | Sets or resets any user's password. Never hash passwords in mongosh |

## Configuration

Every setting is listed, with comments, in [`.env.example`](.env.example). Copy it to `.env`, which git ignores.

| Group | Variables | Required |
|---|---|---|
| Server | `PORT`, `NODE_ENV`, `LOG_LEVEL` | no (defaults: 5000 / development / auto) |
| Database | `MONGODB_URI`, `MONGODB_DB` | **yes** |
| Auth | `JWT_SECRET`, at least 32 characters; the server refuses to start otherwise | **yes** |
| URLs | `PUBLIC_API_URL`, `FRONTEND_URL`, `CORS_ORIGINS` | yes in production |
| Media | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_MEDIA_BUCKET` | **yes** |
| AI | `AI_SERVICE_URL`, `MEDGEMMA_SERVICE_URL`, `OPENAI_API_KEY` | yes for interviews and scans |
| Email | `SMTP_USER`, `SMTP_PASS` | yes for sign-up and password reset |
| Google sign-in | `GOOGLE_CLIENT_ID_WEB`, `GOOGLE_CLIENT_ID_IOS` | no |
| Payments | `PAYMENT_CARD_GATEWAY`, `PAYMENT_WINDOW_MINUTES`, `SAFEPAY_*` | `SAFEPAY_*` only when the gateway is `safepay` |
| Stats | `STATS_TIMEZONE` | no (defaults to `Asia/Karachi`) |

## Project structure

```
backend/
├── server.js          Entry point: loads .env, checks JWT_SECRET, connects to the DB, starts HTTP + Socket.io
├── app.js             Express app: security middleware, routes, error handler (tests import this file)
├── config/            Database connection, Safepay client
├── routes/            URL → controller mapping, plus auth / validation / rate-limit middleware for each route
├── controllers/       Thin HTTP layer: reads the request, calls a service, sends the response
├── services/          All business logic (one file per area: appointments, payments, messaging, PDFs …)
├── models/            Mongoose schemas
├── middleware/        auth (protect / roles), CORS, rate limits, sanitising, validation, media URL signing
├── utils/             Logger, error classes, date helpers, async handler
├── constants/         Shared constant values
├── scripts/           One-off admin CLI scripts
└── tests/             Jest + Supertest suites, plus the in-memory MongoDB and S3 mocks
```

**Rule of thumb:** routes and controllers stay thin. Anything that makes a decision belongs in `services/`, which is also where the tests aim.

## API overview

Every endpoint is under `/api` except the health check and the email pages.
Unless noted, every endpoint needs `Authorization: Bearer <access token>`.

| Base path | Used by | Main endpoints |
|---|---|---|
| `GET /health` | load balancer | Liveness check, no auth |
| `/auth` (HTML) | email links | `verify-email`, `reset-password` pages |
| `/api/auth` | everyone | `register`, `login`, `google`, `refresh`, `logout`, `forgot-password`, `me`, `me/photo`, `me/password`, `me/notifications`, `push-token`, `staff` (admin), `settings` (admin) |
| `/api/patients` | doctor, admin | List and get patients, their reports and appointments |
| `/api/doctors` | public, doctor, admin | Search, `specialties`, `register` + CNIC / selfie / PMDC checks, `me/profile`, `me/availability`, `:id/availability`, reviews, stats, `admin/:id/verify` |
| `/api/sessions` | patient | AI interview: start, `:id/turn`, `:id/transcribe` (voice), history |
| `/api/reports` | patient, doctor | AI reports by patient or session, and their `:id/pdf` |
| `/api/images` | patient, doctor | Upload scans, list (paged with `?limit=&before=`), `:id/pdf`, share with / unshare from a doctor |
| `/api/appointments` | all roles | Book, `my`, `doctor`, `admin` review queue, chat `queries`, `feedback`, `prescription`, `test-uploads`, card / Safepay payment, `review`, `complete`, `cancel` |
| `/api/payments` | mobile, Safepay | `accounts` (fee and payment window), `safepay/webhook` |
| `/api/prescriptions` | patient, doctor | `:id/pdf` |
| `/api/notifications` | doctor, admin | In-app notification list, mark read |
| `/api/stats` | doctor, admin | Dashboard numbers |

The route files in `routes/` are the source of truth for exact paths, roles and validation.

## How things work

- **Auth.** The API issues its own JWTs: a 15-minute access token and a 30-day rotating refresh token.
  - The web app keeps the refresh token in an httpOnly cookie; the mobile app sends it in the request body.
  - Changing or resetting a password signs the user out on every device.
  - Doctors get no session until an admin approves them.
- **Doctor access to patient data.** `canAccessPatient` in `middleware/auth.js` is the single gate. A doctor sees a patient only while their `PatientDoctorAssignment` is `active`.
- **Media.** Files live in a private S3 bucket. MongoDB stores `s3:<key>`, and API responses swap that for a 1-hour signed link. Only the fields listed in `middleware/signMedia.js` are signed.
- **Scans.** A doctor sees a scan only if it belongs to their consultation or the patient shared it with them (`services/scanAccessService.js`).
- **Chat.** Messages are sent over REST (`services/messagingService.js`). Updates are pushed over Socket.io (`services/realtime.js`), whose handshake follows the same token rules as `protect`.
  - Events: `message:new`, `message:updated`, `messages:read`, `conversation:activity`, `notification:new`.
- **Notifications.** In-app notifications are stored in MongoDB and pushed live. Patients also get Expo push notifications and email.
- **Payments.** Card only (Visa / Mastercard). An unpaid booking holds its slot for `PAYMENT_WINDOW_MINUTES`.
  - Statuses: `not_required`, `unpaid`, `paid`, `verified`, `void`, `refund_due`, `refunded`.
- **PDFs.** Reports, scans and prescriptions are rendered once by Puppeteer and cached in S3. After changing a template, bump `TEMPLATE_VERSION` or `RX_TEMPLATE_VERSION` in `services/pdfReportService.js`.
- **Background jobs.** `server.js` runs an hourly check that marks idle interviews as abandoned and releases unpaid bookings.

## Testing

```bash
npm test                          # all suites
npx jest tests/payment.test.js    # one suite
```

- Tests never touch Atlas, S3 or real email: they use `mongodb-memory-server`, `tests/s3Mock.js` and mocked mailers.
- **Known failures:** 4 "Adaptive checkpoint" tests in `tests/session.test.js`, which predate the current work.
- **Flaky:** a messaging socket test can fail when the whole suite runs, but passes when run alone.

## Load test

`scripts/load-test.js` simulates many doctors and patients at once:
- each one loops through opening the appointment, reading the AI report, sending a chat message and listing notifications;
- it prints p50/p95/p99 response times and errors for each step;
- it fails if p95 is above 800 ms or errors are above 1%.

It needs no extra tools.

```bash
LOAD_TEST=1 PORT=5055 node scripts/e2e-system-server.js &   # disposable server + in-memory DB + seeded data
node scripts/load-test.js --users 50 --seconds 30
```

- **`LOAD_TEST=1` turns off the per-IP rate limits,** but only on that throwaway server. Otherwise one machine just measures the limiter (sign-in: 20 / 15 min; writes: 60 / 15 min per IP).
- **Against a staging server,** pass `--url` and `--seed`. Never run it against production: it writes chat messages.

**Baseline (Dec 2026, one laptop running server, database and load):**
- 50 users, 0 errors, about 150 requests/s, p95 about 0.6 s.
- **Known limit:** opening an appointment returns its whole chat history. With about 900 messages in one case, that's about 270 KB per request, and p95 rises above 1 s. Paging the messages would fix it.

## Deployment

The supported setup is the [`Dockerfile`](Dockerfile), run by the root `docker-compose.yml` behind Caddy, which provides HTTPS. The step-by-step guide is in [`deploy/README.md`](../deploy/README.md).

- The image bundles Chrome and its Linux libraries for PDFs, and runs as a non-root user.
- It has a health check on `/health`.

Checklist:

- [ ] `NODE_ENV=production`, a fresh `JWT_SECRET`, and `CORS_ORIGINS` set to the real web domain.
- [ ] HTTPS ends at Caddy (or a load balancer). The API itself listens on plain HTTP.
- [ ] `TRUST_PROXY=1` behind one proxy (compose sets it), so rate limits see real client IPs.
- [ ] AWS keys belong to the restricted `curesense-backend` IAM user, not an admin user.
- [ ] `PUBLIC_API_URL` and `FRONTEND_URL` point at the production domains, not ngrok.
- [ ] Without Docker: Node 26, `npm run setup:pdf`, Chrome's Linux libraries, and `npm start` under pm2 or systemd.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `JWT_SECRET must be set to at least 32 random characters` | Generate one with the command in `.env.example` |
| MongoDB `querySrv EBADRESP` on macOS | `server.js` already switches DNS to 8.8.8.8. Check that your network allows outbound port 27017 |
| macOS: "Google Chrome for Testing Framework … no such file" after `setup:pdf` | Download the same Chrome version's zip from Chrome for Testing, then `ditto -x -k <zip> ~/.cache/puppeteer/chrome/mac_arm-<version>` |
| Phone can't reach the API, or email links are broken | Start ngrok and set `PUBLIC_API_URL` to its URL |
| Interviews or scans fail with 502 / timeout | The EC2 AI service or the SageMaker endpoint is stopped. Check `AI_SERVICE_URL` |
