// Patient profile photo: shows the photo (or initials) with Change / Remove.
// Uploads to PUT /api/auth/me/photo; the photo is what doctors and admins see.
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { API_URL } from "@/constants/api";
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
          <LinearGradient colors={["#3B82F6", "#7C3AED"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
            <Text style={s.initials}>{initialsOf(name)}</Text>
          </LinearGradient>
        )}
        {busy && (
          <View style={s.busy}>
            <ActivityIndicator color="#fff" />
          </View>
        )}
      </View>

      <View style={{ flex: 1, gap: 8 }}>
        <TouchableOpacity style={s.changeBtn} onPress={change} disabled={busy} accessibilityRole="button">
          <Ionicons name="camera-outline" size={16} color="#fff" />
          <Text style={s.changeText}>{photoUrl ? "Change photo" : "Add photo"}</Text>
        </TouchableOpacity>
        {photoUrl ? (
          <TouchableOpacity onPress={remove} disabled={busy} accessibilityRole="button">
            <Text style={s.remove}>Remove photo</Text>
          </TouchableOpacity>
        ) : (
          <Text style={s.hint}>JPG, PNG or WebP · max 3 MB</Text>
        )}
        {msg && <Text style={msg.ok ? s.ok : s.error}>{msg.text}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 16 },
  avatarWrap: { width: 76, height: 76 },
  avatar: {
    width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: "rgba(255,255,255,0.15)",
  },
  initials: { color: "#fff", fontSize: 24, fontWeight: "900" },
  busy: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 38, backgroundColor: "rgba(5,8,22,0.55)",
    alignItems: "center", justifyContent: "center",
  },
  changeBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start",
    backgroundColor: "#2563EB", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10,
  },
  changeText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  remove: { color: "#F87171", fontWeight: "700", fontSize: 13 },
  hint: { color: "rgba(255,255,255,0.45)", fontSize: 12 },
  ok: { color: "#34D399", fontSize: 12 },
  error: { color: "#F87171", fontSize: 12 },
});
