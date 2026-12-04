// bcrypt only uses the first 72 bytes of a password and silently ignores the rest,
// so longer passwords would give a false sense of strength.
const MAX_PASSWORD_BYTES = 72;

// Minimum 8 characters with at least one letter and one number, at most 72 bytes.
function isStrongPassword(pw) {
  return typeof pw === "string"
    && pw.length >= 8
    && Buffer.byteLength(pw, "utf8") <= MAX_PASSWORD_BYTES
    && /[a-zA-Z]/.test(pw)
    && /\d/.test(pw);
}

const WEAK_PASSWORD_MESSAGE =
  "Password must be 8–72 characters long and contain at least one letter and one number";

// Basic structural email check — not a regex so no backtracking risk.
function validateEmail(email) {
  const at  = email.indexOf("@");
  const dot = email.lastIndexOf(".");
  return at > 0 && dot > at + 1 && dot < email.length - 1 && !/\s/.test(email);
}

// Escapes user text for use inside a MongoDB $regex so it is matched literally —
// characters like ( * + would otherwise raise errors or allow very slow patterns.
function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

module.exports = { isStrongPassword, WEAK_PASSWORD_MESSAGE, validateEmail, escapeRegex };
