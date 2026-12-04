import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

// Asks the backend for a PDF report (rendered once, stored privately) and opens
// its short-lived link in the in-app browser, where the system share sheet can
// save it to Files or send it on.
export default function PdfButton({ path, label = "Download PDF report" }: { path: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    setBusy(true);
    setError("");
    try {
      const token = await Storage.getAuthToken();
      const sep = path.includes("?") ? "&" : "?";
      const res = await fetch(`${API_URL}${path}${sep}disposition=inline`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error ?? "Could not prepare the PDF.");
      await WebBrowser.openBrowserAsync(data.url);
    } catch (e: any) {
      setError(e?.message === "Network request failed" ? "Could not connect to the server." : e?.message ?? "Could not prepare the PDF.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      <TouchableOpacity style={[s.btn, busy && s.busy]} onPress={open} disabled={busy} activeOpacity={0.8}>
        {busy ? <ActivityIndicator size="small" color="#BFDBFE" /> : <Ionicons name="download-outline" size={17} color="#BFDBFE" />}
        <Text style={s.text}>{busy ? "Preparing PDF…" : label}</Text>
      </TouchableOpacity>
      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(96,165,250,0.35)",
    backgroundColor: "rgba(59,130,246,0.12)",
    paddingHorizontal: 14,
    marginTop: 12,
  },
  busy: { opacity: 0.7 },
  text: { color: "#BFDBFE", fontSize: 13.5, fontWeight: "700" },
  error: { color: "#FCA5A5", fontSize: 12, marginTop: 6, textAlign: "center" },
});
