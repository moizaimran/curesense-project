const asyncHandler = require("../utils/asyncHandler");
const authService  = require("../services/authService");

const { REFRESH_TTL_MS } = require("../services/tokenService");

// ── Refresh-token transport ───────────────────────────────────────────────────
// Web portal sends "X-Auth-Mode: cookie": the refresh token goes in an httpOnly
// cookie that page scripts can't read. The mobile app keeps it in SecureStore,
// so it gets the token in the JSON body instead.
const REFRESH_COOKIE = "cs_refresh";

function cookieOptions() {
  return {
    httpOnly: true,
    secure:   process.env.NODE_ENV === "production",
    sameSite: "strict",
    path:     "/api/auth",
  };
}

function wantsCookie(req) {
  return req.get("X-Auth-Mode") === "cookie";
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

function readRefreshToken(req) {
  return wantsCookie(req) ? readCookie(req, REFRESH_COOKIE) : req.body?.refresh_token;
}

function sendSession(req, res, session, status = 200) {
  if (!wantsCookie(req)) return res.status(status).json(session);
  const { refresh_token, ...rest } = session;
  res.cookie(REFRESH_COOKIE, refresh_token, { ...cookieOptions(), maxAge: REFRESH_TTL_MS });
  return res.status(status).json(rest);
}

// ── Handlers ──────────────────────────────────────────────────────────────────

const register = asyncHandler(async (req, res) => {
  const result = await authService.registerPatient(req.body);
  res.status(201).json(result);
});

const login = asyncHandler(async (req, res) => {
  sendSession(req, res, await authService.login(req.body));
});

const refresh = asyncHandler(async (req, res) => {
  try {
    sendSession(req, res, await authService.refresh(readRefreshToken(req)));
  } catch (err) {
    if (wantsCookie(req)) res.clearCookie(REFRESH_COOKIE, cookieOptions());
    throw err;
  }
});

const logout = asyncHandler(async (req, res) => {
  const result = await authService.logout(readRefreshToken(req));
  if (wantsCookie(req)) res.clearCookie(REFRESH_COOKIE, cookieOptions());
  res.json(result);
});

const resendVerification = asyncHandler(async (req, res) => {
  res.json(await authService.resendVerification(req.body.email));
});

const googleAuth = asyncHandler(async (req, res) => {
  const result = await authService.googleAuth(req.body.id_token, {
    createIfMissing: req.body.create_if_missing !== false,
  });
  sendSession(req, res, result);
});

const forgotPassword = asyncHandler(async (req, res) => {
  res.json(await authService.forgotPassword(req.body.email));
});

const changePassword = asyncHandler(async (req, res) => {
  sendSession(req, res, await authService.changePassword(req.user, req.body));
});

const createStaff = asyncHandler(async (req, res) => {
  const result = await authService.createStaffUser(req.body);
  res.status(201).json(result);
});

const assignPatient = asyncHandler(async (req, res) => {
  const result = await authService.assignPatientToDoctor(req.body);
  res.json(result);
});

const getMe = asyncHandler(async (req, res) => {
  res.json(await authService.getMe(req.user));
});

const setMyPhoto = asyncHandler(async (req, res) => {
  res.json(await authService.setMyPhoto(req.user, req.body));
});

const removeMyPhoto = asyncHandler(async (req, res) => {
  res.json(await authService.removeMyPhoto(req.user));
});

const updateMe = asyncHandler(async (req, res) => {
  const user = await authService.updateUserName(req.user._id, req.body.name);
  res.json(user);
});

const getNotificationPrefs = asyncHandler(async (req, res) => {
  res.json(await authService.getNotificationPrefs(req.user._id));
});

const updateNotificationPrefs = asyncHandler(async (req, res) => {
  res.json(await authService.updateNotificationPrefs(req.user._id, req.body));
});

const listStaff = asyncHandler(async (req, res) => {
  const result = await authService.listAdminUsers();
  res.json(result);
});

const getSettings = asyncHandler(async (req, res) => {
  const settings = await authService.getSettings();
  res.json(settings);
});

const updateSettings = asyncHandler(async (req, res) => {
  const settings = await authService.updateSettings(req.body);
  res.json(settings);
});

const registerPushToken = asyncHandler(async (req, res) => {
  const result = await authService.registerPushToken(req.user._id, req.body.expo_push_token);
  res.json(result);
});

const clearPushToken = asyncHandler(async (req, res) => {
  const result = await authService.clearPushToken(req.user._id, req.body?.expo_push_token);
  res.json(result);
});

module.exports = {
  setMyPhoto, removeMyPhoto,
  register, login, refresh, logout,
  resendVerification,
  googleAuth,
  forgotPassword, changePassword,
  createStaff, assignPatient,
  getMe, updateMe,
  getNotificationPrefs, updateNotificationPrefs,
  listStaff, getSettings, updateSettings,
  registerPushToken,
  clearPushToken,
};
