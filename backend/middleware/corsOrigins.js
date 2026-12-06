// =============================================================================
// Backend/middleware/corsOrigins.js — browser origins allowed to call the API
//
// Set CORS_ORIGINS (comma-separated) for production; it falls back to
// FRONTEND_URL. Outside production, localhost and LAN addresses are allowed.
// Requests without an Origin header (mobile app, webhooks, curl) aren't affected.
// Shared by Express (app.js) and Socket.io (services/realtime.js).
// =============================================================================
const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d{1,5})?$/;

function allowedOrigins() {
  return new Set((process.env.CORS_ORIGINS || process.env.FRONTEND_URL || "")
    .split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean));
}

function isAllowedOrigin(origin) {
  return !origin
    || allowedOrigins().has(origin)
    || (process.env.NODE_ENV !== "production" && DEV_ORIGIN.test(origin));
}

// cors() / socket.io "origin" option
function corsOrigin(origin, cb) {
  cb(null, isAllowedOrigin(origin));
}

module.exports = { isAllowedOrigin, corsOrigin };
