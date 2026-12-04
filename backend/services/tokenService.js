// =============================================================================
// Backend/services/tokenService.js — access tokens (JWT) and refresh tokens
//
// Access token:  HS256 JWT { sub, role, tv }, 15 minutes. tv must match
//                User.token_version, so bumping the version revokes every token.
// Refresh token: 32 random bytes (hex), 30 days, stored only as a SHA-256 hash.
//                Rotated on every use; reusing a rotated token revokes its family.
// =============================================================================
const crypto       = require("crypto");
const jwt          = require("jsonwebtoken");
const RefreshToken = require("../models/RefreshToken");
const User         = require("../models/User");
const { AppError } = require("../utils/errors");
const logger       = require("../utils/logger");

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS     = 30 * 24 * 60 * 60 * 1000;
// Two tabs refreshing at the same moment both present the same token. A token
// rotated this recently is treated as a race, not theft.
const ROTATION_GRACE_MS  = 30 * 1000;
const TOKEN_FORMAT       = /^[a-f0-9]{64}$/;

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return secret;
}

function randomToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function isTokenFormat(raw) {
  return typeof raw === "string" && TOKEN_FORMAT.test(raw);
}

function signAccessToken(user) {
  return jwt.sign(
    { sub: String(user._id), role: user.role, tv: user.token_version ?? 0 },
    jwtSecret(),
    { algorithm: "HS256", expiresIn: ACCESS_TTL_SECONDS },
  );
}

// Pinning the algorithm blocks "alg: none" and algorithm-confusion tokens.
function verifyAccessToken(token) {
  return jwt.verify(token, jwtSecret(), { algorithms: ["HS256"] });
}

async function issueRefreshToken(userId, family = crypto.randomUUID()) {
  const raw = randomToken();
  await RefreshToken.create({
    token_hash: hashToken(raw),
    user_id:    userId,
    family,
    expires_at: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return raw;
}

// Access + refresh token pair for a freshly authenticated user.
async function issueSession(user) {
  return {
    access_token:  signAccessToken(user),
    expires_in:    ACCESS_TTL_SECONDS,
    refresh_token: await issueRefreshToken(user._id),
  };
}

// Exchanges a refresh token for a new pair. Returns { user, session }.
async function rotateRefreshToken(raw) {
  if (!isTokenFormat(raw)) throw new AppError(SESSION_EXPIRED, 401);

  const now = new Date();
  const doc = await RefreshToken.findOne({ token_hash: hashToken(raw) });
  if (!doc || doc.expires_at <= now) throw new AppError(SESSION_EXPIRED, 401);

  if (doc.revoked_at) {
    const raced = doc.revoke_reason === "rotated" && now - doc.revoked_at < ROTATION_GRACE_MS;
    if (!raced) {
      if (doc.revoke_reason === "rotated") {
        await revokeFamily(doc.family, "reuse");
        logger.warn({ userId: String(doc.user_id) }, "Refresh token reuse detected — session family revoked");
      }
      throw new AppError(SESSION_EXPIRED, 401);
    }
  } else {
    // Claim atomically so two simultaneous requests can't both rotate it
    const claimed = await RefreshToken.updateOne(
      { _id: doc._id, revoked_at: null },
      { $set: { revoked_at: now, revoke_reason: "rotated" } },
    );
    if (!claimed.modifiedCount) {
      const fresh = await RefreshToken.findById(doc._id);
      if (fresh?.revoke_reason !== "rotated") throw new AppError(SESSION_EXPIRED, 401);
    }
  }

  const user = await User.findById(doc.user_id);
  if (!user) throw new AppError(SESSION_EXPIRED, 401);

  return {
    user,
    session: {
      access_token:  signAccessToken(user),
      expires_in:    ACCESS_TTL_SECONDS,
      refresh_token: await issueRefreshToken(user._id, doc.family),
    },
  };
}

async function revokeFamily(family, reason) {
  await RefreshToken.updateMany(
    { family, revoked_at: null },
    { $set: { revoked_at: new Date(), revoke_reason: reason } },
  );
}

// Logout: ends the device session the token belongs to. Unknown tokens are ignored.
async function revokeRefreshToken(raw) {
  if (!isTokenFormat(raw)) return;
  const doc = await RefreshToken.findOne({ token_hash: hashToken(raw) }).select("family");
  if (doc) await revokeFamily(doc.family, "logout");
}

async function revokeAllForUser(userId, reason) {
  await RefreshToken.updateMany(
    { user_id: userId, revoked_at: null },
    { $set: { revoked_at: new Date(), revoke_reason: reason } },
  );
}

module.exports = {
  ACCESS_TTL_SECONDS,
  REFRESH_TTL_MS,
  randomToken,
  hashToken,
  isTokenFormat,
  signAccessToken,
  verifyAccessToken,
  issueSession,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllForUser,
};
