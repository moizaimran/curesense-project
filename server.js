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

require("./config/firebase");   // initialise Firebase Admin before anything else imports it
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

connectDB().then(() => {
  app.listen(PORT, () => console.log(`[Express] Server running on port ${PORT}`));
  runAbandonCheck();
  setInterval(runAbandonCheck, ABANDON_CHECK_INTERVAL_MS);
});
