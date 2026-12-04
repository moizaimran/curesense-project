// =============================================================================
// Backend/server.js — entry point
//
// Responsibility: load env, connect DB, then start listening.
// All route/middleware setup lives in app.js so tests can reuse the same app
// against an in-memory MongoDB without starting a real server.
// =============================================================================
require("dotenv").config();

// macOS mDNSResponder returns EBADRESP for MongoDB Atlas SRV records on some networks.
// Override to use Google's public DNS for all dns.resolve* calls (including resolveSrv).
require("dns").setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);

// Access tokens are signed with this secret; a short one could be brute-forced offline.
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("[Config] JWT_SECRET must be set to at least 32 random characters. Generate one with:\n" +
    "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"");
  process.exit(1);
}

const connectDB = require("./config/db");
const app       = require("./app");
const logger    = require("./utils/logger");
const { abandonInactiveSessions } = require("./services/sessionService");
const { expireUnpaidAppointments } = require("./services/paymentService");

const PORT = process.env.PORT || 5000;
const ABANDON_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly

async function runAbandonCheck() {
  try {
    const count = await abandonInactiveSessions();
    if (count) logger.info({ count }, "Marked idle interview sessions as abandoned");
  } catch (err) {
    logger.error({ err }, "Abandoned-session check failed");
  }
  try {
    const released = await expireUnpaidAppointments();
    if (released) logger.info({ released }, "Released unpaid appointments past their payment window");
  } catch (err) {
    logger.error({ err }, "Unpaid-appointment check failed");
  }
}

// Close the PDF browser and exit, so restarts (nodemon, pm2, systemd) don't hang
async function shutdown(signal) {
  logger.info({ signal }, "Shutting down");
  await require("./services/pdfService").closeBrowser().catch(() => {});
  await require("./services/realtime").close().catch(() => {});
  process.exit(0);
}
process.once("SIGINT",  () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

connectDB().then(() => {
  // One HTTP server for the REST API and Socket.io (live messaging)
  const server = require("http").createServer(app);
  require("./services/realtime").init(server);
  server.listen(PORT, () => console.log(`[Express] Server running on port ${PORT} (REST + Socket.io)`));
  runAbandonCheck();
  setInterval(runAbandonCheck, ABANDON_CHECK_INTERVAL_MS);
});
