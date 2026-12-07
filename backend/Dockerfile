# CureSense backend — production image
#
#   docker build -t curesense-backend backend/
#   docker run --env-file backend/.env -p 5000:5000 curesense-backend
#
# Settings come from the environment at run time (see .env.example); nothing
# secret is baked into the image. Builds on both x86-64 and ARM (e.g. AWS
# Graviton, Apple Silicon).
FROM node:26-bookworm-slim

# Chromium for PDF rendering (Puppeteer). Debian's package exists for both CPU
# architectures — the Chrome build Puppeteer downloads itself is x86-64 only on
# Linux — and pulls in every library it needs.
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium fonts-liberation fonts-noto-color-emoji ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=5000 \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PDF_CHROME_NO_SANDBOX=true

WORKDIR /app

# Dependencies first, so code changes don't reinstall them
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

# Run as the unprivileged "node" user that ships with the image
RUN chown -R node:node /app
USER node

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
