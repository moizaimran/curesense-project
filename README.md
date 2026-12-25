# CureSense

An AI-assisted clinical consultation platform.

1. A patient describes their symptoms to an AI interviewer in the mobile app.
2. The patient gets a plain-English summary, and books and pays for a specialist.
3. The doctor receives a structured clinical report with a ranked differential diagnosis.
4. Patient and doctor chat live, share scans, and the doctor issues a prescription.

## Repository layout

One repository and one `main` branch, with each part of the system in its own folder:

| Folder | What it is | Stack | Docs |
|---|---|---|---|
| [`backend/`](backend/) | REST API + live chat | Node.js, Express, MongoDB, Socket.io | [README](backend/README.md) |
| [`web/`](web/) | Doctor and admin portal | React 19, Vite, Tailwind, Redux | [README](web/README.md) |
| [`mobile/`](mobile/) | Patient app | Expo SDK 58, React Native, Expo Router | [README](mobile/README.md) |
| [`ai-service/`](ai-service/) | Interview, diagnosis, scan analysis | Python, Flask, OpenAI, FAISS, EC2/Ollama | [README](ai-service/README.md) |

Each folder is self-contained: it has its own dependencies, `.env.example` and tests, and you run commands from inside it.

> **History.** Until December 2026 each part lived on its own branch: `backend`, `moiza-branch` (web), `mobile` and `hassan-branch` (AI). Those branches were merged into these folders with their full commit history, so `git log backend/server.js` still shows every change. The old branches are frozen as a read-only archive. Don't commit to them.

## Architecture

```
 ┌───────────────┐   ┌──────────────────┐
 │  Mobile app   │   │  Web portal      │
 │  (patients)   │   │  (doctors/admin) │
 └──────┬────────┘   └────────┬─────────┘
        │  HTTPS (REST) + Socket.io (live chat, notifications)
        ▼                     ▼
 ┌─────────────────────────────────────────┐
 │  Backend API (Express)                  │──► MongoDB Atlas
 │  auth · appointments · payments · chat  │──► S3 (private media, signed links)
 │  reports · PDFs (Puppeteer)             │──► Gmail SMTP, Expo Push, Safepay
 └──────────────────┬──────────────────────┘
                    │  HTTP
                    ▼
 ┌─────────────────────────────────────────┐
 │  AI service (Flask on EC2, port 5001)   │──► OpenAI GPT + Whisper
 │  interview · diagnosis · PDF analysis   │──► MedGemma via Ollama (X-ray / CT / MRI)
 └─────────────────────────────────────────┘
```

**Roles**

| Role | Where | How the account is created |
|---|---|---|
| Patient | Mobile app | Self sign-up with email verification, or Google |
| Doctor | Web portal | Self sign-up with CNIC + selfie; **an admin must approve them** before they can sign in |
| Admin | Web portal | Created by another admin. The first one comes from `node scripts/seed-admin.js` in `backend/` |

## Server commands

### EC2 (backend + AI service)

**Start:**
```bash
# 1. Start the EC2 instance
aws ec2 start-instances --instance-ids i-0c875ff75ecf16897 --region ap-southeast-2

# 2. Wait ~60 s for it to boot, then SSH in and start the services
ssh -i ~/.ssh/curesense-ai-key.pem ubuntu@3.105.138.217 \
  "pm2 start all && sudo systemctl start curesense-ai && pm2 list"
```

**Stop:**
```bash
# 1. Stop services inside EC2
ssh -i ~/.ssh/curesense-ai-key.pem ubuntu@3.105.138.217 \
  "pm2 stop all && sudo systemctl stop curesense-ai"

# 2. Stop the EC2 instance (saves cost)
aws ec2 stop-instances --instance-ids i-0c875ff75ecf16897 --region ap-southeast-2
```

**Check status:**
```bash
ssh -i ~/.ssh/curesense-ai-key.pem ubuntu@3.105.138.217 "pm2 list && sudo systemctl status curesense-ai --no-pager | tail -5"
```

> EC2 IP: `3.105.138.217` (ap-southeast-2, Elastic IP — never changes)
> Backend: port `5000` · AI service: port `5001`

### Web portal (local)

```bash
cd web && npm run dev          # http://localhost:5173
# Stop: Ctrl+C
```

### Mobile app (local)

```bash
cd mobile && npx expo start --clear    # scan QR with Expo Go (SDK 58)
# Stop: Ctrl+C
```

---

## Run everything locally

```bash
git clone https://github.com/moizaimran/curesense-project.git curesense
cd curesense
```

Then start each part in its own terminal, in this order:

```bash
# 1. Backend: http://localhost:5000
cd backend && cp .env.example .env && npm install && npm run setup:pdf && npm run dev

# 2. Public URL for phones and email links
ngrok http 5000 --domain=<your-ngrok-domain>

# 3. Web portal: http://localhost:5173
cd web && npm install && npm run dev

# 4. Mobile app: scan the QR code with Expo Go (SDK 58)
cd mobile && cp .env.example .env.local && npm install && npx expo start --clear
```

The AI features need the EC2 instance running (see Server commands above). Without it, interviews and scan analysis fail; everything else works.

## Configuration

Every part has a commented `.env.example`. Copy it, then fill it in. Real env files are git-ignored and must never be committed.

| Part | Copy to | Key settings |
|---|---|---|
| `backend/` | `.env` | `MONGODB_URI`, `JWT_SECRET`, AWS / S3, `AI_SERVICE_URL`, SMTP, payments |
| `web/` | `.env.local` | `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID` |
| `mobile/` | `.env.local` | `EXPO_PUBLIC_API_URL` |
| `ai-service/` | `.env` | `OPENAI_API_KEY`, index folders, Ollama host |

Rules for secrets:

- Nothing in the web or mobile env files is secret: anyone can read those values in the shipped app.
- Every secret stays in the backend or the AI service.
- `google-services.json` and `GoogleService-Info.plist` stay out of git. EAS gets them as file variables.

## How we work

`main` is always the code that is live, or ready to go live. Nobody commits to it directly.

```bash
git switch main && git pull                 # 1. start from the latest main
git switch -c feat/chat-upload              # 2. a short-lived branch named after the work
# … edit any folders the change needs (e.g. backend/ + mobile/), commit …
git push -u origin feat/chat-upload         # 3. push, then open a Pull Request into main on GitHub
```

4. The other person reviews the pull request, and it's merged once the tests pass.
5. Delete the branch after the merge, then `git switch main && git pull`.

**Conventions**

- **Branch names** describe the work, not the person: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- **Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org/), with the area in brackets: `feat(chat): …`, `fix(payments): …`.
- **One feature is one branch**, even when it touches several folders. If an API changes, update the backend route, its tests and every client that calls it in the same pull request.
- **Pull before you push.** If `git pull` reports a conflict, resolve it, rerun the tests, then push.
- **Match letter case exactly in imports.** macOS ignores case but Linux servers don't, so a wrong case breaks the production build.
- **When you add a setting**, add it to that folder's `.env.example` with a comment.
- **Releases** are tagged on `main`, for example `git tag v1.0.0 && git push --tags`. A tag records exactly which backend, web, mobile and AI code went live together.

## Testing

| Folder | Command | What runs |
|---|---|---|
| `backend/` | `npm test` | Jest + Supertest on an in-memory MongoDB (~550 tests) |
| `web/` | `npm test` / `npx playwright test` | Vitest unit tests / Playwright E2E with a mocked API |
| `mobile/` | `npm test` / `npx tsc --noEmit` / `maestro test .maestro/` | Jest screen tests / type check / Maestro UI flows |
| `ai-service/` | `python -m pytest -q` (after `pip install -r requirements-test.txt`) | pytest on preprocessing, output parsing and endpoints, with models faked |

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs these automatically on every pull request and on `main`, but only for the folders that changed:

| Folder | Checks |
|---|---|
| `backend/` | Tests + coverage floor |
| `web/` | Lint, unit tests + coverage floor, production build; browser tests (Playwright, with accessibility checks) |
| `backend/` + `web/` | **Full system:** the real backend + database + web app play a whole consultation (`web/e2e-system`) |
| `mobile/` | Type check, tests + coverage floor |
| `ai-service/` | Tests + coverage floor |
| (all) | Security audit of production packages (report only) |

API response shapes the web relies on are pinned by shared **contracts** ([`contracts/`](contracts/README.md)), checked by both the backend and the web tests.

The AI's medical quality is checked separately with the evaluation set in `ai-service/eval/` (run by hand; it calls the real model).

## Deployment

[`deploy/README.md`](deploy/README.md) is the full guide:

- **Backend and web portal** run on one server with `docker compose`. Caddy provides automatic HTTPS for `app.<domain>` and `api.<domain>`.
- **The AI service** runs on the GPU EC2 instance under systemd ([`ai-service/deploy/`](ai-service/deploy/README.md)).

## Before each release

1. **CI must be green.** It covers unit, API, screen, browser and full-system tests, plus contracts.
2. **Run the AI evaluation set** in full mode (`ai-service/eval`).
3. **Run the load test** against staging (`backend/scripts/load-test.js`).
4. **Work through the [manual test checklist](docs/MANUAL_TEST_CHECKLIST.md)** on a real iPhone, a real Android phone and a laptop.

## Production checklist

- [ ] Backend: `NODE_ENV=production`, a fresh `JWT_SECRET`, `CORS_ORIGINS` set to the real domain, HTTPS via Caddy (or a load balancer).
- [ ] Backend AWS keys belong to the restricted `curesense-backend` IAM user, not an admin.
- [ ] Rotate every key that was ever shared or used in development (AWS, OpenAI, Hugging Face, Safepay, SMTP).
- [ ] Web is built with the production `VITE_API_URL`, and the host serves `index.html` for every path.
- [ ] Mobile is built with EAS using the production `EXPO_PUBLIC_API_URL`, with push credentials uploaded.
- [ ] AI service: installed from `requirements.lock.txt`, running under systemd/gunicorn on EC2; Ollama installed with `medgemma2` model pulled for scan analysis.
