const asyncHandler   = require("../utils/asyncHandler");
const paymentService = require("../services/paymentService");

// POST /api/appointments/:id/payment/card   (patient, sandbox gateway)
const payByCard = asyncHandler(async (req, res) => {
  res.json(await paymentService.payByCard(req.params.id, req.user, req.body));
});

// POST /api/appointments/:id/payment/wallet (patient, EasyPaisa / JazzCash TID)
const payByWallet = asyncHandler(async (req, res) => {
  res.json(await paymentService.payByWallet(req.params.id, req.user, req.body));
});

// POST /api/appointments/:id/payment/safepay (patient — get Safepay checkout URL)
const safepaySession = asyncHandler(async (req, res) => {
  res.json(await paymentService.createSafepaySession(req.params.id, req.user, req.body));
});

// GET /api/appointments/:id/payment/safepay/status (patient — poll Safepay directly)
const safepayVerify = asyncHandler(async (req, res) => {
  res.json(await paymentService.verifySafepayPayment(req.params.id, req.user));
});

// POST /api/payments/safepay/webhook (Safepay server → no user auth)
const safepayWebhook = asyncHandler(async (req, res) => {
  // req.rawBody is captured by the express.json verify hook in app.js
  const rawBody   = req.rawBody || Buffer.from(JSON.stringify(req.body));
  const signature = req.headers["x-sfpy-signature"] || "";
  res.json(await paymentService.handleSafepayWebhook(req.body, rawBody, signature));
});

// PATCH /api/appointments/admin/:id/payment (admin: reject TID / mark refunded)
const adminPaymentDecision = asyncHandler(async (req, res) => {
  res.json(await paymentService.adminPaymentDecision(req.params.id, req.body, req.user._id));
});

// GET /api/payments/accounts (any signed-in user)
const getPaymentAccounts = asyncHandler(async (req, res) => {
  res.json(await paymentService.getPaymentAccounts());
});

module.exports = { payByCard, payByWallet, safepaySession, safepayVerify, safepayWebhook, adminPaymentDecision, getPaymentAccounts };
