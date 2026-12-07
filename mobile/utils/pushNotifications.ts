// Push notifications (Expo, SDK 57).
//
// · initPushNotifications() — called once the patient is signed in: sets how
//   notifications show in the foreground, registers this phone's Expo push token
//   with the backend (PATCH /api/auth/push-token), and opens the right chat when a
//   notification is tapped. Returns a cleanup function.
// · unregisterPushNotifications() — on sign-out, so this phone stops getting the
//   account's notifications.
//
// The native modules are loaded lazily and only where push can work. An app build
// made before expo-notifications was added, Expo Go on Android (no remote push since
// SDK 53), the web and simulators all skip push quietly instead of crashing.
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import type * as NotificationsModule from "expo-notifications";

import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

type Notifications = typeof NotificationsModule;
type Response = NotificationsModule.NotificationResponse;

const TOKEN_KEY = "expo_push_token";

let activeConversation: string | null = null;

// The chat screen sets this while it's open, so its own messages don't pop up as banners
export function setActiveConversation(appointmentId: string | null) {
  activeConversation = appointmentId;
}

let native: { N: Notifications; isDevice: boolean } | null | undefined;

function loadNative() {
  if (native !== undefined) return native;
  native = null;
  if (Platform.OS === "web") return native;
  if (Platform.OS === "android" && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return native;
  try {
    const N: Notifications = require("expo-notifications");
    const { isDevice } = require("expo-device");
    native = { N, isDevice: !!isDevice };
  } catch (e: any) {
    console.warn("[push] Notifications aren't in this app build yet — rebuild the app to enable them.", e?.message ?? "");
  }
  return native;
}

function easProjectId(): string | undefined {
  return Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
}

async function register(N: Notifications): Promise<void> {
  // Android: a channel must exist before asking permission / getting a token
  if (Platform.OS === "android") {
    await N.setNotificationChannelAsync("default", {
      name: "Messages and updates",
      importance: N.AndroidImportance.MAX,
    });
  }

  let { status } = await N.getPermissionsAsync();
  if (status !== "granted") ({ status } = await N.requestPermissionsAsync());
  if (status !== "granted") return; // patient said no — they still get emails

  const projectId = easProjectId();
  if (!projectId) {
    console.warn("[push] No EAS projectId in app config — run `eas init` to enable push notifications");
    return;
  }
  const { data: pushToken } = await N.getExpoPushTokenAsync({ projectId });

  const auth = await Storage.getAuthToken();
  if (!auth) return;
  const res = await fetch(`${API_URL}/api/auth/push-token`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
    body: JSON.stringify({ expo_push_token: pushToken }),
  });
  if (res.ok) await Storage.setItemAsync(TOKEN_KEY, pushToken);
}

// Where a tapped notification should take the patient (null = just open the app)
export function routeForNotification(response: Response | null) {
  const data = (response?.notification.request.content.data ?? {}) as Record<string, unknown>;
  if (typeof data.appointment_id === "string" && data.appointment_id) {
    // A new prescription lives on the Details tab; everything else opens the chat as usual
    const params: Record<string, string> = { appointment_id: data.appointment_id };
    if (data.type === "prescription") params.tab = "details";
    return { pathname: "/(patient)/appointment-detail", params };
  }
  return null;
}

export function initPushNotifications(openRoute: (route: object) => void): () => void {
  const mod = loadNative();
  if (!mod) return () => {};
  const { N, isDevice } = mod;

  N.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = (notification.request.content.data ?? {}) as Record<string, unknown>;
      const inOpenChat =
        data.type === "message" && !!activeConversation && String(data.appointment_id) === activeConversation;
      return { shouldShowBanner: !inOpenChat, shouldShowList: !inOpenChat, shouldPlaySound: !inOpenChat, shouldSetBadge: false };
    },
  });

  if (isDevice) register(N).catch((e) => console.warn("[push] Registration failed:", e?.message ?? e));

  const open = (response: Response | null) => {
    const route = routeForNotification(response);
    if (route) openRoute(route);
  };
  // App was opened by tapping a notification (also covers a tap made while signed out)
  try {
    const last = N.getLastNotificationResponse();
    if (last) {
      N.clearLastNotificationResponse();
      open(last);
    }
  } catch {
    // not available on this platform
  }
  const sub = N.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}

// Call while still signed in (needs the access token).
export async function unregisterPushNotifications(accessToken: string | null): Promise<void> {
  const pushToken = await Storage.getItemAsync(TOKEN_KEY).catch(() => null);
  if (!pushToken) return;
  await Storage.deleteItemAsync(TOKEN_KEY).catch(() => {});
  if (!accessToken) return;
  fetch(`${API_URL}/api/auth/push-token`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ expo_push_token: pushToken }),
  }).catch(() => {});
}
