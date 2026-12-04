import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

type Appointment = {
  _id: string;
  status: string;
  requested_slot?: { date?: string; start_time?: string };
  doctor_id?: { specialty?: string; hospital_clinic?: string; user_id?: { name?: string } } | null;
};

const SHAREABLE = new Set(["confirmed", "completed"]);

async function authed(path: string, init: RequestInit = {}) {
  const token = await Storage.getAuthToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

function doctorName(a: Appointment) {
  const name = a.doctor_id?.user_id?.name || "Your doctor";
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
}

function fmtDate(d?: string) {
  return d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
}

// Share one scan with a chosen doctor: it's posted into that consultation's chat
// and only that doctor can see it. The patient can stop sharing at any time.
export default function ShareScanScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { image_id, label } = useLocalSearchParams<{ image_id: string; label?: string }>();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [sharedWith, setSharedWith] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [list, scan] = await Promise.all([authed("/api/appointments/my"), authed(`/api/images/${image_id}`)]);
        setAppointments((Array.isArray(list) ? list : list.results ?? []).filter((a: Appointment) => SHAREABLE.has(a.status)));
        setSharedWith(new Set((scan.shared_with ?? []).map((s: any) => String(s.appointment_id))));
      } catch (e: any) {
        setError(e.message ?? "Could not load your doctors");
      } finally {
        setLoading(false);
      }
    })();
  }, [image_id]);

  async function share(a: Appointment) {
    setBusy(a._id);
    setError("");
    try {
      await authed(`/api/images/${image_id}/share`, {
        method: "POST",
        body: JSON.stringify({ appointment_id: a._id, note: note.trim() || undefined, client_id: Crypto.randomUUID() }),
      });
      setSharedWith((prev) => new Set(prev).add(a._id));
      setDone(a._id);
    } catch (e: any) {
      setError(e.message ?? "Could not share the scan");
    } finally {
      setBusy(null);
    }
  }

  async function unshare(a: Appointment) {
    setBusy(a._id);
    setError("");
    try {
      await authed(`/api/images/${image_id}/share/${a._id}`, { method: "DELETE" });
      setSharedWith((prev) => {
        const next = new Set(prev);
        next.delete(a._id);
        return next;
      });
      if (done === a._id) setDone(null);
    } catch (e: any) {
      setError(e.message ?? "Could not stop sharing");
    } finally {
      setBusy(null);
    }
  }

  return (
    <LinearGradient colors={["#050816", "#08112A", "#101B45"]} style={{ flex: 1 }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[s.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => router.back()} style={s.back} accessibilityLabel="Back" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Share scan</Text>
            <Text style={s.subtitle} numberOfLines={1}>{label || "Choose the doctor to share it with"}</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
          <View style={s.info}>
            <Ionicons name="lock-closed-outline" size={16} color="#93C5FD" />
            <Text style={s.infoText}>
              Only the doctor you choose can see this scan. It's posted into your conversation with them, and you can stop sharing at any time.
            </Text>
          </View>

          <Text style={s.label}>Add a note (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={500}
            placeholder="e.g. This is the X-ray from last week"
            placeholderTextColor="rgba(255,255,255,0.3)"
            style={s.input}
            multiline
          />

          {!!error && <Text style={s.error}>{error}</Text>}

          {loading ? (
            <ActivityIndicator color="#60A5FA" style={{ marginTop: 30 }} />
          ) : appointments.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="people-outline" size={28} color="rgba(255,255,255,0.25)" />
              <Text style={s.emptyText}>
                You don't have a confirmed appointment yet. Once a doctor's appointment is confirmed, you can share scans with them here.
              </Text>
            </View>
          ) : (
            appointments.map((a) => {
              const isShared = sharedWith.has(a._id);
              return (
                <View key={a._id} style={s.card}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.doctor}>{doctorName(a)}</Text>
                    <Text style={s.meta}>
                      {[a.doctor_id?.specialty, fmtDate(a.requested_slot?.date), a.status === "completed" ? "Completed" : "Confirmed"].filter(Boolean).join(" · ")}
                    </Text>
                    {done === a._id && (
                      <TouchableOpacity onPress={() => router.push({ pathname: "/(patient)/appointment-detail", params: { appointment_id: a._id } } as any)}>
                        <Text style={s.link}>Shared — open conversation</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {busy === a._id ? (
                    <ActivityIndicator color="#60A5FA" />
                  ) : isShared ? (
                    <TouchableOpacity style={[s.btn, s.btnStop]} onPress={() => unshare(a)}>
                      <Text style={s.btnStopText}>Stop sharing</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={s.btn} onPress={() => share(a)}>
                      <Ionicons name="share-social-outline" size={15} color="#fff" />
                      <Text style={s.btnText}>Share</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  back: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  title: { color: "#fff", fontSize: 18, fontWeight: "800" },
  subtitle: { color: "rgba(255,255,255,0.5)", fontSize: 12.5, marginTop: 2 },
  body: { paddingHorizontal: 16, gap: 12 },
  info: {
    flexDirection: "row", gap: 8, padding: 12, borderRadius: 12,
    backgroundColor: "rgba(59,130,246,0.10)", borderWidth: 1, borderColor: "rgba(59,130,246,0.25)",
  },
  infoText: { flex: 1, color: "rgba(255,255,255,0.75)", fontSize: 12.5, lineHeight: 18 },
  label: { color: "rgba(255,255,255,0.6)", fontSize: 12, fontWeight: "700", marginTop: 4 },
  input: {
    minHeight: 60, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "rgba(255,255,255,0.05)", color: "#fff", padding: 12, fontSize: 14, textAlignVertical: "top",
  },
  error: { color: "#FCA5A5", fontSize: 12.5 },
  empty: { alignItems: "center", gap: 10, padding: 24 },
  emptyText: { color: "rgba(255,255,255,0.5)", fontSize: 13, textAlign: "center", lineHeight: 19 },
  card: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.05)", borderWidth: 1, borderColor: "rgba(255,255,255,0.08)",
  },
  doctor: { color: "#fff", fontSize: 15, fontWeight: "700" },
  meta: { color: "rgba(255,255,255,0.5)", fontSize: 12, marginTop: 2 },
  link: { color: "#60A5FA", fontSize: 12.5, fontWeight: "700", marginTop: 6 },
  btn: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9, paddingHorizontal: 14,
    borderRadius: 10, backgroundColor: "#2563EB",
  },
  btnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  btnStop: { backgroundColor: "rgba(248,113,113,0.12)", borderWidth: 1, borderColor: "rgba(248,113,113,0.35)" },
  btnStopText: { color: "#FCA5A5", fontSize: 13, fontWeight: "700" },
});
