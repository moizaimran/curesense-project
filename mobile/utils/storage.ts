import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { API_URL } from "@/constants/api";

export async function getItemAsync(key: string): Promise<string | null> {
  if (Platform.OS === "web") return await AsyncStorage.getItem(key);
  return await SecureStore.getItemAsync(key);
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

// ── Session ───────────────────────────────────────────────────────────────────
// The access token (15 min) is kept in memory only. The refresh token (30 days)
// is kept in SecureStore and exchanged for a new pair whenever the access token
// is about to expire. The server rotates the refresh token on every use.

const REFRESH_KEY = "refresh_token";
const REFRESH_EARLY_MS = 60 * 1000;

export type Session = { access_token: string; expires_in: number; refresh_token: string };

let accessToken: string | null = null;
let accessExpiresAt = 0;
let refreshing: Promise<string | null> | null = null;

export async function saveSession(session: Session): Promise<void> {
  accessToken = session.access_token;
  accessExpiresAt = Date.now() + session.expires_in * 1000 - REFRESH_EARLY_MS;
  await setItemAsync(REFRESH_KEY, session.refresh_token);
}

async function clearSession(): Promise<void> {
  accessToken = null;
  accessExpiresAt = 0;
  await deleteItemAsync(REFRESH_KEY);
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh_token = await getItemAsync(REFRESH_KEY);
  if (!refresh_token) return null;
  try {
    const res = await fetch(`${API_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token }),
    });
    // 401 = session revoked or expired (e.g. password reset); anything else may be temporary
    if (res.status === 401) {
      await clearSession();
      return null;
    }
    if (!res.ok) return null;
    const data = await res.json();
    await saveSession(data);
    return data.access_token;
  } catch {
    return null; // offline — keep the refresh token and try again next time
  }
}

// Returns a valid access token for the signed-in user, or null if nobody is
// signed in. Use this for all authenticated API calls.
export async function getAuthToken(): Promise<string | null> {
  if (accessToken && Date.now() < accessExpiresAt) return accessToken;
  // One refresh at a time — each refresh rotates the stored token
  refreshing ??= refreshAccessToken().finally(() => { refreshing = null; });
  return refreshing;
}

// Ends this device's session on the server and forgets it locally.
export async function signOut(): Promise<void> {
  // Stop this account's push notifications reaching this phone (needs a valid
  // access token, and getting one may rotate the refresh token — so do it first).
  // Lazy imports keep storage.ts free of native notification/socket modules in tests.
  // Never let this block sign-out.
  try {
    const access = await getAuthToken();
    await require("@/utils/pushNotifications").unregisterPushNotifications(access);
    require("@/utils/unreadReplies").resetUnreadReplies();
    require("@/utils/unseenCompleted").resetUnseenCompleted();
  } catch {
    // ignore — the session below is still revoked and cleared
  }

  const refresh_token = await getItemAsync(REFRESH_KEY);
  if (refresh_token) {
    fetch(`${API_URL}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token }),
    }).catch(() => {});
  }
  await clearSession();
  await deleteItemAsync("role");
  await deleteItemAsync("patient_id");
  // Lazy import keeps storage.ts free of the socket client in tests
  require("@/utils/socket").disconnectSocket();
}
