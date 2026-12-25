import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

export type SignInResult =
  | { ok: true; profileComplete: boolean }
  | { ok: false; unverified: true }
  | { ok: false; unverified?: false; error: string };

// Stores the session plus the role/patient_id the patient screens read.
// The app is for patients; doctor and admin accounts use the web portal.
async function finishSignIn(data: any): Promise<SignInResult> {
  if (data.user?.role !== "patient") {
    await Storage.saveSession(data);
    await Storage.signOut();
    return { ok: false, error: "This app is for patients. Doctors and admins sign in on the CureSense web portal." };
  }
  const profileComplete = data.user.profile_complete !== false;
  await Storage.saveSession(data);
  await Storage.setItemAsync("role", data.user.role);
  await Storage.setItemAsync("patient_id", data.user.patient_id?.toString() ?? "");
  await Storage.setItemAsync("profile_complete", profileComplete ? "true" : "false");
  return { ok: true, profileComplete };
}

async function post(path: string, body: object) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

export async function signInWithPassword(email: string, password: string): Promise<SignInResult> {
  console.log("[auth] API_URL =", API_URL);
  try {
    const { res, data } = await post("/api/auth/login", { email: email.trim(), password });
    if (data.code === "EMAIL_NOT_VERIFIED") return { ok: false, unverified: true };
    if (!res.ok) return { ok: false, error: data.error ?? "Login failed." };
    return await finishSignIn(data);
  } catch {
    return { ok: false, error: "Could not connect to the server. Please try again." };
  }
}

export async function signInWithGoogleToken(idToken: string): Promise<SignInResult> {
  try {
    const { res, data } = await post("/api/auth/google", { id_token: idToken });
    if (!res.ok) return { ok: false, error: data.error ?? "Google sign-in failed." };
    return await finishSignIn(data);
  } catch {
    return { ok: false, error: "Could not connect to the server. Please try again." };
  }
}
