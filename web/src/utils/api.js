// =============================================================================
// web/src/utils/api.js
// Thin fetch wrapper — attaches the Bearer token automatically.
// Use the named helpers (api.get, api.post, api.patch) throughout the app.
//
// Auth endpoints (/api/auth/*) are sent with cookies and "X-Auth-Mode: cookie",
// so the refresh token lives in an httpOnly cookie page scripts can't read.
// A 401 on any other call triggers one silent refresh, then the call is retried.
// =============================================================================

const BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

let onUnauthorized = null;
let refreshSession = null;

// Called with no arguments when an authenticated request is rejected with 401
// and the session can't be refreshed; main.jsx uses it to sign the user out.
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

// handler(failedToken) → a fresh access token, or null when the session is over.
export function setSessionRefresher(handler) {
  refreshSession = handler;
}

function send(method, path, body, token) {
  const isAuthCall = path.startsWith("/api/auth/");
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (isAuthCall) headers["X-Auth-Mode"] = "cookie";

  return fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: isAuthCall ? "include" : "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function request(method, path, body, token) {
  let res = await send(method, path, body, token);

  if (res.status === 401 && token && refreshSession) {
    const fresh = await refreshSession(token);
    if (fresh) res = await send(method, path, body, fresh);
  }

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && onUnauthorized) onUnauthorized();
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (data.code) err.code = data.code;
    throw err;
  }
  return data;
}

export const api = {
  get:   (path, token)        => request("GET",   path, undefined, token),
  post:  (path, body, token)  => request("POST",  path, body,      token),
  patch: (path, body, token)  => request("PATCH", path, body,      token),
  put:   (path, body, token)  => request("PUT",   path, body,      token),
  del:   (path, token)        => request("DELETE", path, undefined, token),
};
