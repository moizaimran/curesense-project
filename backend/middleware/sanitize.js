// =============================================================================
// Backend/middleware/sanitize.js — blocks MongoDB operator injection
//
// A body like { "email": { "$ne": null } } would otherwise turn a lookup into
// "any user". No legitimate request uses keys starting with "$", so reject them.
// =============================================================================
const MAX_DEPTH = 32;

function hasOperatorKey(value, depth = 0) {
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((v) => hasOperatorKey(v, depth + 1));
  return Object.keys(value).some((k) => k.startsWith("$") || hasOperatorKey(value[k], depth + 1));
}

function rejectMongoOperators(req, res, next) {
  if (hasOperatorKey(req.body) || hasOperatorKey(req.query)) {
    return res.status(400).json({ error: "Invalid request" });
  }
  next();
}

module.exports = { rejectMongoOperators, hasOperatorKey };
