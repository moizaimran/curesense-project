import { api } from "./api";

const ROLE_ERRORS = {
  doctor: "This login is for doctors only",
  admin:  "This login is for admins only",
};

const NETWORK_ERROR = "Network error — check your connection and try again.";

// Server messages are already user-facing; only a failed fetch (no status) needs a translation.
function friendly(err) {
  if (err.status) return err;
  return new Error(NETWORK_ERROR);
}

// Enforces the portal's role and the doctor approval status on a fresh session.
// Returns { token, user } for the auth slice; throws Error with a user-facing message.
async function finishPortalSignIn(session, expectedRole) {
  const { access_token: token, user } = session;

  if (user.role !== expectedRole) {
    await signOutOfPortal();
    throw new Error(ROLE_ERRORS[expectedRole]);
  }

  // Doctor accounts require admin approval before they can use the portal.
  if (expectedRole === "doctor" && user.doctor_profile?.status === "pending") {
    await signOutOfPortal();
    const err = new Error("Your account is pending admin verification of your PMDC registration. You will receive an email once approved.");
    err.code = "PENDING_APPROVAL";
    throw err;
  }

  if (expectedRole === "doctor" && user.doctor_profile?.status === "rejected") {
    await signOutOfPortal();
    const err = new Error("Your account application was not approved. Please contact support for more information.");
    err.code = "ACCOUNT_REJECTED";
    throw err;
  }

  return { token, user };
}

export async function signInToPortal(email, password, expectedRole) {
  let session;
  try {
    session = await api.post("/api/auth/login", { email: email.trim(), password });
  } catch (err) {
    throw friendly(err);
  }
  return finishPortalSignIn(session, expectedRole);
}

// Google sign-in for existing accounts only — portal accounts are created through registration.
export async function signInWithGoogleToPortal(idToken, expectedRole) {
  let session;
  try {
    session = await api.post("/api/auth/google", { id_token: idToken, create_if_missing: false });
  } catch (err) {
    throw friendly(err);
  }
  return finishPortalSignIn(session, expectedRole);
}

export async function signOutOfPortal() {
  await api.post("/api/auth/logout").catch(() => {});
}

// Exchanges the refresh cookie for { access_token, user }. Concurrent callers share
// one request, because each refresh rotates the cookie.
let inflight = null;
export function refreshPortalSession() {
  inflight ??= api.post("/api/auth/refresh").finally(() => { inflight = null; });
  return inflight;
}

export async function requestPasswordReset(email) {
  return api.post("/api/auth/forgot-password", { email: email.trim() });
}
