// =============================================================================
// config/safepay.js — Safepay payment gateway helper
//
// SDK: @sfpy/node-core  (POST /order/payments/v3/ → tracker token)
// Checkout: https://sandbox.api.getsafepay.com/embedded/?tracker=...
// Webhook HMAC: HMAC-SHA256 of the raw request body, key = SAFEPAY_SECRET
// =============================================================================
const crypto  = require("crypto");
const { Safepay: SafepayClient, checkout } = require("@sfpy/node-core");

const SAFEPAY_API_KEY = process.env.SAFEPAY_API_KEY    || "";
const SAFEPAY_SECRET  = process.env.SAFEPAY_SECRET_KEY || "";  // env: SAFEPAY_SECRET_KEY
const SAFEPAY_HOST    = process.env.SAFEPAY_HOST       || "https://sandbox.api.getsafepay.com";
const SAFEPAY_ENV     = process.env.SAFEPAY_ENV        || "sandbox";

let _client = null;
function getClient() {
  if (!_client) {
    _client = new SafepayClient(SAFEPAY_SECRET, {
      host:     SAFEPAY_HOST,
      authType: "secret",
    });
  }
  return _client;
}

// Create a payment tracker and a guest passport token (TBT).
// Amount must be in paisa (PKR × 100).
// Returns { token, tbt } — both are needed to build the checkout URL.
async function createTracker(amountPaisa) {
  const sfpy = getClient();
  const [trackerResp, passportResp] = await Promise.all([
    sfpy.payments.session.setup({
      merchant_api_key: SAFEPAY_API_KEY,
      intent:           "CYBERSOURCE",
      mode:             "payment",
      currency:         "PKR",
      amount:           amountPaisa,
    }),
    sfpy.client.passport.create({}),
  ]);
  return {
    token: trackerResp.data.tracker.token,
    tbt:   passportResp.data,  // passport token used by the checkout page as TBT bearer
  };
}

// Build the hosted checkout URL the mobile app opens in a browser.
// tbt is the passport token that authenticates the checkout page as a TBT bearer.
function checkoutUrl(trackerToken, tbt, { redirectUrl, cancelUrl } = {}) {
  return checkout.createCheckoutUrl({
    env:     SAFEPAY_ENV,
    tracker: trackerToken,
    tbt,
    source:  "mobile",
    ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
    ...(cancelUrl   ? { cancel_url:   cancelUrl   } : {}),
  });
}

// Verify the HMAC-SHA256 signature Safepay sends in x-sfpy-signature.
// rawBody must be the raw request Buffer (see app.js rawBody capture).
function verifySignature(rawBody, signature) {
  if (!SAFEPAY_SECRET || !signature || !rawBody) return false;
  try {
    const expected = crypto
      .createHmac("sha256", SAFEPAY_SECRET)
      .update(rawBody)
      .digest("hex");
    return crypto.timingSafeEqual(
      Buffer.from(expected, "hex"),
      Buffer.from(signature.trim(), "hex")
    );
  } catch {
    return false;
  }
}

module.exports = { createTracker, checkoutUrl, verifySignature, SAFEPAY_SECRET, SAFEPAY_ENV, SAFEPAY_API_KEY };
