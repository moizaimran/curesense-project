// =============================================================================
// Backend/routes/paymentRoutes.js — mounted at /api/payments
// (per-appointment payment actions live under /api/appointments/:id/payment)
// =============================================================================
const express = require("express");
const router  = express.Router();
const { getPaymentAccounts, safepayWebhook } = require("../controllers/paymentController");
const { protect }                            = require("../middleware/auth");

// Enabled methods + admin wallet accounts, shown on the checkout screen
router.get("/accounts", protect, getPaymentAccounts);

// Safepay webhook — no user auth (called by Safepay's servers after payment)
// Raw body is captured by the express.json verify hook in app.js for HMAC verification
router.post("/safepay/webhook", safepayWebhook);

module.exports = router;
