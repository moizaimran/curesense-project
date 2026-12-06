// Patient profile photo: shows the photo (or initials) with Change / Remove.
// Uploads to PUT /api/auth/me/photo; the photo is what doctors and admins see.
import { useState } from "react";
import { ActivityIndicator, Image, Platform, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, space, type } from "@/constants/theme";
import { pickPhoto } from "@/utils/pickImage";
import * as Storage from "@/utils/storage";

export function initialsOf(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

async function call(method: "PUT" | "DELETE", body?: object) {
  const token = await Storage.getAuthToken();
  const res = await fetch(`${API_URL}/api/auth/me/photo`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong");
  return data as { photo_url: string };
}

type Props = { photoUrl: string; name: string; onChange: (url: string) => void };

export default function ProfilePhotoPicker({ photoUrl, name, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function change() {
    setMsg(null);
    try {
      const picked = await pickPhoto();
      if (!picked) return;
      setBusy(true);
      const { photo_url } = await call("PUT", { image_base64: picked.base64 });
      onChange(photo_url);
      setMsg({ ok: true, text: "Photo updated." });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message ?? "Could not upload photo" });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setMsg(null);
    setBusy(true);
    try {
      await call("DELETE");
      onChange("");
      setMsg({ ok: true, text: "Photo removed." });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message ?? "Could not remove photo" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={s.row}>
      <View style={s.avatarWrap}>
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={s.avatar} accessibilityLabel="Your profile photo" />
        ) : (
          <View style={[s.avatar, { backgroundColor: color.primary }]}>
            <Text style={s.initials}>{initialsOf(name)}</Text>
          </View>
        )}
        {busy && (
          <View style={s.busy}>
            <ActivityIndicator color={color.onPrimary} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, gap: space.xs, alignItems: "flex-start" }}>
        <Button
          compact
          variant="secondary"
          icon="camera-outline"
          label={photoUrl ? "Change photo" : "Add photo"}
          onPress={change}
          disabled={busy}
        />
        {photoUrl ? (
          <Button compact variant="ghost" label="Remove photo" onPress={remove} disabled={busy} style={{ paddingHorizontal: 0 }} />
        ) : (
          <Text style={type.caption}>JPG, PNG or WebP, up to 3 MB</Text>
        )}
        {msg && <Text style={[type.caption, { color: msg.ok ? color.successText : color.dangerText }]}>{msg.text}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.lg },
  avatarWrap: { width: 76, height: 76 },
  // Same treatment as the Profile tab avatar: brand fill, white ring, soft shadow
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: color.surface,
    ...Platform.select({
      ios: { shadowColor: color.navy, shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
      android: { elevation: 3 },
      web: { boxShadow: "0 0 0 2px #D7E8F6, 0 4px 12px rgba(18, 59, 99, 0.16)" } as object,
    }),
  },
  initials: { fontFamily: font.bold, color: color.onPrimary, fontSize: 26, letterSpacing: 0.5 },
  busy: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 38, backgroundColor: "rgba(12,40,67,0.55)",
    alignItems: "center", justifyContent: "center",
  },
});
