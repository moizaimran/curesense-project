import Constants from "expo-constants";
import { Platform } from "react-native";

// Backend base URL, picked in this order:
//  1. EXPO_PUBLIC_API_URL — from `.env.local` in development, or the EAS
//     environment for builds (see .env.example). Builds must always set it.
//  2. Development: the laptop running `npx expo start`. The phone already
//     downloads the app code from that machine, so the backend is on the same
//     address (port 5000) — this works on any Wi-Fi with nothing to edit.
//  3. Browser (`expo start --web`) or no dev-server address: localhost.
const BACKEND_PORT = 5000;

function devMachineUrl(): string | undefined {
  // e.g. "192.168.1.23:8081" — only present while running from the dev server.
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  // A tunnel host (*.exp.direct) only serves the app code, not the backend.
  return host && /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? `http://${host}:${BACKEND_PORT}` : undefined;
}

function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  if (!__DEV__) {
    // A release build without a backend URL can't work — fail at launch, loudly,
    // instead of quietly calling a made-up address.
    throw new Error("EXPO_PUBLIC_API_URL is not set for this build. Set it in the EAS environment and rebuild.");
  }
  if (Platform.OS !== "web") {
    const dev = devMachineUrl();
    if (dev) return dev;
  }
  return `http://localhost:${BACKEND_PORT}`;
}

export const API_URL = resolveApiUrl();
