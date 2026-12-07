# CureSense web portal — production image
#
# Stage 1 builds the static site; stage 2 serves it with Caddy, which also gets
# HTTPS certificates automatically and proxies the API domain to the backend
# (config: deploy/Caddyfile, mounted by docker-compose.yml).
#
#   docker build -t curesense-web \
#     --build-arg VITE_API_URL=https://api.example.com \
#     --build-arg VITE_GOOGLE_CLIENT_ID=<web client id> web/
#
# VITE_* values are public — they end up in the JavaScript bundle.

FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL
ARG VITE_GOOGLE_CLIENT_ID
RUN test -n "$VITE_API_URL" || (echo "Build arg VITE_API_URL is required (the public API URL)" && exit 1)
RUN npm run build

FROM caddy:2.10-alpine
COPY --from=build /app/dist /srv
