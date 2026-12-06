# Deploying CureSense

## The production picture

```
                 ┌──────────────────── App server (any small VM, Docker) ───────────────────┐
 Web browsers ──►│ Caddy  ── app.<domain> → web portal (static files)                       │
 Mobile app   ──►│ (HTTPS)── api.<domain> → backend container (REST + Socket.io) :5000      │
                 └──────────────────────────────────────┬──────────────────────────────────┘
                                                        │
       MongoDB Atlas ◄──────────────────────────────────┤
       S3 (private media) ◄─────────────────────────────┤
       AI service: GPU EC2 (systemd) :5001 ◄────────────┘──► SageMaker (MedGemma)
```

| Part | Runs on | How it's started | Config |
|---|---|---|---|
| Backend | App server, Docker | `docker compose` (restarts automatically) | `backend/.env` |
| Web portal | App server, Docker (Caddy) | `docker compose` | `deploy/.env` (domains, public build settings) |
| HTTPS | Caddy | Automatic Let's Encrypt certificates and renewal | `deploy/Caddyfile` |
| AI service | GPU EC2 | systemd (`curesense-ai.service`) | `ai-service/.env`; see [ai-service/deploy](../ai-service/deploy/README.md) |
| Mobile app | App Store / Play Store | EAS Build | `EXPO_PUBLIC_API_URL=https://api.<domain>` in the EAS environment |

## First deployment of the app server

**1. Get a server.** Any small Linux VM works, for example an EC2 `t3.small` or a Lightsail instance with 2 GB RAM. Chrome, used for PDFs, needs about 1 GB.

**2. Prepare the network.**
- Open ports **80** and **443** to the internet.
- Port 22 is for SSH; allow it only from your IP.
- Point two DNS A records at the server's public IP: `app.<domain>` and `api.<domain>`.

**3. Install Docker** (Ubuntu): `curl -fsSL https://get.docker.com | sh`, then `sudo usermod -aG docker $USER` and log in again.

**4. Get the code and configure it.**

```bash
git clone https://github.com/moizaimran/curesense-project.git ~/curesense && cd ~/curesense
cp deploy/.env.example deploy/.env        # WEB_DOMAIN, API_DOMAIN
cp backend/.env.example backend/.env      # production values — see the checklist below
```

**5. Start everything.**

```bash
docker compose --env-file deploy/.env up -d --build
docker compose ps                          # both services "running"; backend "healthy"
curl https://api.<domain>/health           # {"status":"ok"}
```

Caddy requests the HTTPS certificates on the first start. It needs the DNS records from step 2 to already point at the server.

## Production values in `backend/.env`

- [ ] `NODE_ENV=production` (compose sets it too) and a **new** `JWT_SECRET`.
- [ ] `PUBLIC_API_URL=https://api.<domain>`, `FRONTEND_URL=https://app.<domain>`, `CORS_ORIGINS=https://app.<domain>`.
- [ ] `MONGODB_URI` for the production Atlas cluster. In Atlas Network Access, allow the server's IP.
- [ ] AWS keys of the restricted **`curesense-backend`** IAM user, and the production `S3_MEDIA_BUCKET`.
- [ ] `AI_SERVICE_URL` and `MEDGEMMA_SERVICE_URL` pointing at the AI EC2 instance (private IP if both are in the same VPC).
- [ ] SMTP, Google client IDs, and Safepay keys (live keys + `PAYMENT_CARD_GATEWAY=safepay` when ready).

`TRUST_PROXY=1` is set by compose, so rate limits see each user's real IP behind Caddy.

## Everyday operations

| Task | Command (in `~/curesense`) |
|---|---|
| Deploy the latest `main` | `git pull && docker compose --env-file deploy/.env up -d --build` |
| Deploy a release tag | `git fetch --tags && git checkout v1.2.0 && docker compose --env-file deploy/.env up -d --build` |
| Roll back | Check out the previous tag, then the same `up -d --build` |
| Logs | `docker compose logs -f backend` (or `web`) |
| Restart backend | `docker compose restart backend` |
| Status | `docker compose ps` |

Certificates are stored in the `caddy_data` volume, so restarts and rebuilds keep them.

## Notes

- **Web domain and API domain must be subdomains of the same domain.** The web sign-in cookie is `SameSite=Strict`, which only works within one site.
- **Upload size.** Caddy accepts request bodies up to 200 MB, matching the backend's current limit for CT/MRI uploads.
- **No Docker on the app server?** Run the backend with Node 26 under a process manager (for example `pm2 start server.js --name curesense-backend` plus `pm2 startup`). Host `web/dist` on any static host that serves `index.html` for unknown paths, such as S3 + CloudFront or Amplify.
