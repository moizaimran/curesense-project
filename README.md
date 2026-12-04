# CureSense Backend

Express + MongoDB API for the CureSense web portal (doctors, admins) and mobile app (patients).
One HTTP server carries both the REST API and Socket.io (live consultation chat).

## After you pull

```bash
npm install          # new packages land often (e.g. socket.io, puppeteer, sharp)
npm run setup:pdf    # once per machine: downloads the Chrome that PDF generation uses
```

If `npm run setup:pdf` leaves a broken Chrome (macOS: "Google Chrome for Testing Framework … no such file"),
download the same version's zip from Chrome for Testing and unpack it with `ditto -x -k <zip> ~/.cache/puppeteer/chrome/mac_arm-<version>`.
Linux servers also need Chrome's system libraries.

## Run

```bash
npm run dev          # nodemon
npm start            # node server.js
npm test             # Jest (in-memory MongoDB, S3 and Chrome are mocked)
```

The phone app and email links need the backend reachable from outside — run ngrok alongside it:

```bash
ngrok http 5000 --domain=<your-ngrok-domain>
```

## Environment (`.env`, never committed)

| Variable | Purpose |
|---|---|
| `PORT` | default 5000 |
| `MONGODB_URI`, `MONGODB_DB` | database |
| `JWT_SECRET` | signs access tokens — **at least 32 random characters** (server refuses to start otherwise) |
| `PUBLIC_API_URL` | base URL in verification / password-reset email links (the ngrok URL in dev) |
| `FRONTEND_URL` | web portal URL (doctor "go to sign in" link after verifying email) |
| `CORS_ORIGINS` | production: comma-separated web origins allowed to call the API |
| `NODE_ENV` | set `production` in production (secure cookies, strict CORS) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` | S3 media + Rekognition — use the restricted `curesense-backend` IAM user, not an admin key |
| `S3_MEDIA_BUCKET` | private media bucket (e.g. `curesense-media-dev`) |
| `SMTP_USER`, `SMTP_PASS` | Gmail account for emails |
| `GOOGLE_CLIENT_ID_WEB`, `GOOGLE_CLIENT_ID_IOS` | Google sign-in token audiences |
| `OPENAI_API_KEY` | transcription, CNIC reading |
| `AI_SERVICE_URL`, `MEDGEMMA_SERVICE_URL` | interview / imaging AI services |
| `SAFEPAY_API_KEY`, `SAFEPAY_SECRET_KEY`, `SAFEPAY_HOST`, `SAFEPAY_ENV`, `PAYMENT_CARD_GATEWAY` | card payments |

## Things to know

- **Auth** is our own JWT: 15-minute access tokens + 30-day rotating refresh tokens
  (httpOnly cookie for web, body for mobile). Changing/resetting a password signs out every device.
  Unapproved doctors get no session. Set or reset a password from the CLI: `node scripts/set-password.js <email> <password>`.
- **Media** lives in a private S3 bucket. MongoDB stores `s3:<key>`; API responses swap it for a
  1-hour signed link (`middleware/signMedia.js` — only the listed media fields are signed).
- **Scans** are only visible to a doctor if they belong to that doctor's consultation or the patient
  shared them (`services/scanAccessService.js`).
- **Chat** (`services/messagingService.js`): sending stays on REST; changes are pushed over Socket.io
  (`services/realtime.js`), whose handshake uses the same token rules as `protect`.
- **PDFs** (reports, scans, prescriptions) are rendered once by Puppeteer and cached in S3. After changing
  a template, bump `TEMPLATE_VERSION` or `RX_TEMPLATE_VERSION` in `services/pdfReportService.js`.
- **Known test failures**: the 4 "Adaptive checkpoint" tests in `tests/session.test.js` predate this work.
