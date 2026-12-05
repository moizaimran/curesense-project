import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Text, View } from "react-native";

import { Button } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, space, type } from "@/constants/theme";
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
    <View style={{ marginTop: space.md, gap: space.xs }}>
      <Button
        label={busy ? "Preparing PDF…" : label}
        variant="secondary"
        icon="download-outline"
        loading={busy}
        onPress={open}
      />
      {!!error && (
        <Text style={[type.caption, { color: color.dangerText }]} accessibilityRole="alert">
          {error}
        </Text>
      )}
    </View>
  );
}
