import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useAutoError } from "@/utils/useAutoMessage";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar, Button, EmptyState, Notice, ScreenHeader, StatusText, TextField } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, layout, radius, space, type as t } from "@/constants/theme";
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
  return d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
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
  const [error, setError] = useAutoError();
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
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.column}>
          <ScreenHeader title="Share scan" subtitle={label || "Choose the doctor to share it with"} onBack={() => router.back()} />
        </View>

        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
          {!!error && <Notice tone="danger">{error}</Notice>}

          <Text style={[t.heading, { color: color.navy }]} accessibilityRole="header">Choose a doctor</Text>

          {loading ? (
            <ActivityIndicator color={color.primary} style={{ marginTop: 30 }} accessibilityLabel="Loading your doctors" />
          ) : appointments.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title="No confirmed appointments"
              message="Once a doctor confirms your appointment, you can share scans with them here."
            />
          ) : (
            appointments.map((a) => {
              const isShared = sharedWith.has(a._id);
              const when = fmtDate(a.requested_slot?.date);
              return (
                <View key={a._id} style={s.card}>
                  <View style={s.cardTop}>
                    <Avatar name={doctorName(a)} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={t.heading} numberOfLines={1}>{doctorName(a)}</Text>
                      <Text style={t.caption}>
                        {[a.doctor_id?.specialty, when].filter(Boolean).join(", ")}
                      </Text>
                      <StatusText value={a.status} label={a.status === "completed" ? "Completed" : "Confirmed"} />
                    </View>
                  </View>
                  {isShared && (
                    <View style={s.sharedRow}>
                      <Ionicons name="checkmark-circle" size={18} color={color.success} />
                      <Text style={[t.label, { color: color.successText, flex: 1 }]}>Shared with this doctor</Text>
                    </View>
                  )}
                  <View style={s.actions}>
                    {isShared ? (
                      <Button compact variant="danger" label="Stop sharing" loading={busy === a._id} onPress={() => unshare(a)} style={{ flex: 1 }} />
                    ) : (
                      <Button compact icon="share-social-outline" label="Share" loading={busy === a._id} disabled={busy !== null} onPress={() => share(a)} style={{ flex: 1 }} />
                    )}
                    {done === a._id && (
                      <Button
                        compact
                        variant="secondary"
                        label="Open conversation"
                        onPress={() => router.push({ pathname: "/(patient)/appointment-detail", params: { appointment_id: a._id } } as any)}
                        style={{ flex: 1 }}
                      />
                    )}
                  </View>
                </View>
              );
            })
          )}

          {/* Note field and privacy notice below the doctor list */}
          <TextField
            label="Note for your doctor (optional)"
            value={note}
            onChangeText={setNote}
            maxLength={500}
            placeholder="For example: this is the X-ray from last week"
            multiline
          />

          <View style={s.info}>
            <Ionicons name="lock-closed" size={16} color={color.navy} />
            <Text style={[t.caption, { flex: 1, color: color.inkSoft }]}>
              Only the doctor you choose can see this scan. It goes into your conversation with them, and you can stop sharing at any time.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  body: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter, gap: space.lg },
  info: {
    flexDirection: "row", gap: space.sm, padding: space.md, borderRadius: radius.md,
    backgroundColor: color.primarySoft, borderWidth: 1, borderColor: color.primaryLine,
  },
  card: {
    gap: space.md, padding: space.lg, borderRadius: radius.lg,
    backgroundColor: color.surface, borderWidth: 1, borderColor: color.line,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: space.md },
  sharedRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  actions: { flexDirection: "row", gap: space.sm },
});
