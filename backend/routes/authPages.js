// =============================================================================
// Backend/routes/authPages.js — pages opened from verification / reset emails
//
// Served by the backend (not the web portal) so the links also work on phones.
// GET only shows a page; the token is used by the POST behind a button, because
// email scanners (Outlook Safe Links, Gmail) open GET links automatically and
// would otherwise use up the single-use token before the user clicks.
// Plain HTML forms, no scripts. The only dynamic values are escaped.
// =============================================================================
const express      = require("express");
const authService  = require("../services/authService");
const { isTokenFormat } = require("../services/tokenService");
const { AppError } = require("../utils/errors");
const { WEAK_PASSWORD_MESSAGE } = require("../utils/validation");
const { authLimiter } = require("../middleware/rateLimiter");
const logger       = require("../utils/logger");

const router = express.Router();

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function page(res, { title, body, status = 200 }) {
  res.status(status)
    .set("Cache-Control", "no-store")
    .type("html")
    .send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · CureSense</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
         padding: 16px; background: #050816; color: #EAF1FF; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
  .card { width: 100%; max-width: 420px; background: #0A1433; border: 1px solid rgba(255,255,255,.1);
          border-radius: 20px; padding: 32px 28px; }
  .brand { font-weight: 900; font-size: 20px; margin-bottom: 20px; }
  h1 { font-size: 21px; margin: 0 0 10px; }
  p { color: rgba(234,241,255,.7); line-height: 1.55; font-size: 14.5px; margin: 0 0 18px; }
  label { display: block; font-size: 13px; font-weight: 700; margin: 0 0 6px; color: rgba(234,241,255,.8); }
  input[type=password] { width: 100%; padding: 12px 14px; margin-bottom: 14px; border-radius: 12px;
          border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.06); color: #EAF1FF; font-size: 15px; }
  button, .btn { display: block; width: 100%; padding: 14px; border: 0; border-radius: 12px; cursor: pointer;
          background: linear-gradient(135deg,#1D4ED8,#7C3AED); color: #fff; font-size: 15px; font-weight: 800;
          text-align: center; text-decoration: none; }
  .error { background: rgba(248,113,113,.1); border: 1px solid rgba(248,113,113,.3); color: #FCA5A5;
           padding: 10px 12px; border-radius: 10px; font-size: 13.5px; margin-bottom: 16px; }
  .hint { font-size: 12.5px; color: rgba(234,241,255,.45); margin-top: -6px; }
</style>
</head>
<body><main class="card"><div class="brand">&#9889; CureSense</div>${body}</main></body>
</html>`);
}

function invalidLink(res, what) {
  return page(res, {
    title:  "Link expired",
    status: 400,
    body:   `<h1>This link is invalid or has expired</h1>
<p>${what === "reset"
      ? "Request a new reset link with “Forgot password” on the sign-in screen."
      : "Request a new verification link from the sign-in screen."}</p>`,
  });
}

function signInHint(role) {
  if (role === "doctor" || role === "admin") {
    const portal = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
    return `<a class="btn" href="${escapeHtml(portal)}/login?verified=true">Go to sign in</a>`;
  }
  return "<p>Return to the CureSense app and sign in.</p>";
}

// ── Email verification ────────────────────────────────────────────────────────

router.get("/verify-email", (req, res) => {
  const token = req.query.token;
  if (!isTokenFormat(token)) return invalidLink(res, "verify");
  page(res, {
    title: "Verify your email",
    body:  `<h1>Verify your email</h1>
<p>Confirm this is your email address to finish setting up your CureSense account.</p>
<form method="post" action="verify-email">
  <input type="hidden" name="token" value="${escapeHtml(token)}">
  <button type="submit">Confirm my email</button>
</form>`,
  });
});

router.post("/verify-email", authLimiter, async (req, res) => {
  try {
    const { role } = await authService.verifyEmailToken(req.body?.token);
    page(res, {
      title: "Email verified",
      body:  `<h1>Email verified</h1>
<p>${role === "doctor"
        ? "Thanks! Your account is still waiting for an admin to approve your PMDC registration — we'll email you once it's approved."
        : "Your email address is confirmed."}</p>
${signInHint(role)}`,
    });
  } catch (err) {
    if (!(err instanceof AppError)) logger.error({ err }, "verify-email page failed");
    invalidLink(res, "verify");
  }
});

// ── Password reset ────────────────────────────────────────────────────────────

function resetForm(res, token, error, status = 200) {
  page(res, {
    title: "Choose a new password",
    status,
    body:  `<h1>Choose a new password</h1>
${error ? `<div class="error" role="alert">${escapeHtml(error)}</div>` : ""}
<form method="post" action="reset-password">
  <input type="hidden" name="token" value="${escapeHtml(token)}">
  <label for="password">New password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="72">
  <label for="confirm">Confirm new password</label>
  <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="72">
  <p class="hint">At least 8 characters, including a letter and a number.</p>
  <button type="submit">Reset password</button>
</form>`,
  });
}

router.get("/reset-password", (req, res) => {
  const token = req.query.token;
  if (!isTokenFormat(token)) return invalidLink(res, "reset");
  resetForm(res, token);
});

router.post("/reset-password", authLimiter, async (req, res) => {
  const { token, password, confirm } = req.body || {};
  if (!isTokenFormat(token)) return invalidLink(res, "reset");
  if (typeof password !== "string" || password !== confirm)
    return resetForm(res, token, "The two passwords don't match.", 400);

  try {
    await authService.resetPassword(token, password);
    page(res, {
      title: "Password reset",
      body:  `<h1>Password reset</h1>
<p>Your password has been changed and you've been signed out on all devices. You can now sign in with your new password.</p>`,
    });
  } catch (err) {
    if (!(err instanceof AppError)) {
      logger.error({ err }, "reset-password page failed");
      return invalidLink(res, "reset");
    }
    // Weak password → show the form again; bad/expired token → expired page
    if (err.message === WEAK_PASSWORD_MESSAGE) return resetForm(res, token, err.message, 400);
    invalidLink(res, "reset");
  }
});

module.exports = router;
