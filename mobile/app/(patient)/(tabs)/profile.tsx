import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, EmptyState } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, layout, radius, shadow, space, type } from "@/constants/theme";

// ── Types ──────────────────────────────────────────────────────────────────────

interface UserData {
  name: string;
  email: string;
  role: string;
  photo_url?: string;
}

interface PatientData {
  dob: string;
  gender: string;
  contact: { phone: string; email: string };
  medical_conditions: string[];
  allergies: string[];
  current_medications: string[];
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function formatDob(raw: string) {
  if (!raw) return "—";
  const d = new Date(raw);
  return isNaN(d.getTime())
    ? raw
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [user, setUser] = useState<UserData | null>(null);
  const [patient, setPatient] = useState<PatientData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Load on first focus, and refresh when returning from Settings (name / phone may have changed)
  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, []),
  );

  async function fetchData() {
    try {
      const token = await Storage.getAuthToken();
      const patient_id = await Storage.getItemAsync("patient_id");

      if (!token) {
        // null can mean the refresh token is gone (not signed in) OR a network
        // error hit while trying to refresh a valid session. Only redirect on
        // the former — a network blip shouldn't sign the user out.
        const rt = await Storage.getItemAsync("refresh_token");
        if (!rt) router.replace("/" as any);
        setError("Could not connect. Check your connection and try again.");
        return;
      }

      const headers = { Authorization: `Bearer ${token}` };

      const [meRes, patRes] = await Promise.all([
        fetch(`${API_URL}/api/auth/me`, { headers }),
        fetch(`${API_URL}/api/patients/${patient_id}`, { headers }),
      ]);

      if (!meRes.ok) throw new Error("Session expired");

      setUser(await meRes.json());
      if (patRes.ok) setPatient(await patRes.json());
    } catch (e: any) {
      setError(e.message ?? "Failed to load profile");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    await Storage.signOut();
    router.replace("/");
  }

  // ── Loading / error ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={[s.center, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" />
        <Text style={[type.body, { color: color.muted, marginTop: space.md }]}>Loading your profile</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[s.center, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <EmptyState
          icon="cloud-offline-outline"
          title="Your profile didn't load"
          message="Check your connection, then try again."
          action={
            <View style={{ gap: space.sm, marginTop: space.md }}>
              <Button label="Try again" icon="refresh" onPress={() => { setError(""); setLoading(true); fetchData(); }} />
              <Button label="Sign out" variant="danger" icon="log-out-outline" onPress={handleLogout} />
            </View>
          }
        />
      </View>
    );
  }

  // ── Main ─────────────────────────────────────────────────────────────────────

  const conditions = patient?.medical_conditions ?? [];
  const allergies = patient?.allergies ?? [];
  const medications = patient?.current_medications ?? [];

  return (
    <View style={s.screen}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[s.content, { paddingTop: insets.top + space.lg, paddingBottom: space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Identity */}
        <View style={s.identity}>
          {user?.photo_url ? (
            <Image source={{ uri: user.photo_url }} style={s.avatar} accessibilityLabel="Your profile photo" />
          ) : (
            <View style={[s.avatar, s.avatarEmpty]}>
              <Text style={s.avatarText}>{initials(user?.name ?? "")}</Text>
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={type.display} numberOfLines={2} accessibilityRole="header">
              {user?.name}
            </Text>
            <Text style={[type.body, { color: color.muted }]} numberOfLines={1}>
              {user?.email}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/(patient)/settings" as any)}
            style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: color.primarySoft }]}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={6}
          >
            <Ionicons name="settings-outline" size={22} color={color.navy} />
          </Pressable>
        </View>

        {/* Start a consultation — the one action this screen leads to */}
        <Pressable
          onPress={() => router.push("/(patient)/interview" as any)}
          style={({ pressed }) => [s.consult, pressed && { backgroundColor: color.primaryPressed }]}
          accessibilityRole="button"
          accessibilityLabel="Start a consultation"
        >
          <View style={s.consultIcon}>
            <Ionicons name="mic" size={22} color={color.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.heading, { color: color.onPrimary }]}>Start a consultation</Text>
            <Text style={[type.body, { color: "#DCE9F7" }]}>Describe how you feel. We'll prepare a report for your doctor.</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={color.onPrimary} />
        </Pressable>

        {/* Allergies first: the one thing a doctor must never miss */}
        <Text style={s.section} accessibilityRole="header">Health record</Text>
        <View style={s.sheet}>
          <RecordGroup title="Allergies" items={allergies} warn />
          <RecordGroup title="Medical conditions" items={conditions} />
          <RecordGroup title="Current medications" items={medications} last />
        </View>

        <Text style={s.section} accessibilityRole="header">About you</Text>
        <View style={s.sheet}>
          <InfoRow label="Gender" value={patient?.gender ? patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1) : "Not set"} />
          <InfoRow label="Date of birth" value={formatDob(patient?.dob ?? "")} />
          <InfoRow label="Phone" value={patient?.contact?.phone || "Not set"} last />
        </View>
        <Text style={[type.caption, { marginTop: space.sm }]}>To change these details, open Settings.</Text>

        <Button label="Sign out" variant="danger" icon="log-out-outline" onPress={handleLogout} style={{ marginTop: space.xxl }} />
      </ScrollView>
    </View>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function InfoRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <Text style={[type.body, { color: color.muted }]}>{label}</Text>
      <Text style={[type.bodyStrong, { flexShrink: 1, textAlign: "right" }]}>{value}</Text>
    </View>
  );
}

function RecordGroup({ title, items, warn, last }: { title: string; items: string[]; warn?: boolean; last?: boolean }) {
  const flagged = warn && items.length > 0;
  return (
    <View style={[s.group, !last && s.rowLine]}>
      <View style={s.groupHead}>
        {flagged && <Ionicons name="warning" size={18} color={color.warning} />}
        <Text style={[type.bodyStrong, flagged && { color: color.warningText }]}>{title}</Text>
        <Text style={[type.caption, { marginLeft: "auto" }]}>{items.length === 0 ? "None reported" : items.length}</Text>
      </View>
      {items.length > 0 && (
        <View style={s.tags}>
          {items.map((item) => (
            <Text key={item} style={[s.tag, flagged && s.tagWarn]}>
              {item}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, backgroundColor: color.bg, alignItems: "center", justifyContent: "center", padding: space.xl },
  content: { paddingHorizontal: layout.gutter, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },

  identity: { flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.xl },
  avatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3,
    borderColor: color.surface,
    ...Platform.select({
      ios: { shadowColor: color.navy, shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
      android: { elevation: 3 },
      web: { boxShadow: "0 0 0 2px #D7E8F6, 0 4px 12px rgba(18, 59, 99, 0.16)" } as object,
    }),
  },
  avatarEmpty: { backgroundColor: color.primary, alignItems: "center", justifyContent: "center" },
  avatarText: { ...type.title, color: color.onPrimary, letterSpacing: 0.5 },
  iconBtn: {
    width: layout.tapTarget,
    height: layout.tapTarget,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },

  consult: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: color.primary,
  },
  consultIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },

  section: { ...type.heading, marginTop: space.xl, marginBottom: space.sm },
  sheet: {
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
    ...shadow,
  },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md, minHeight: 52 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: color.line },

  group: { paddingVertical: space.md },
  groupHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
  tag: {
    ...type.body,
    color: color.inkSoft,
    backgroundColor: color.surfaceAlt,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  tagWarn: { color: color.warningText, backgroundColor: color.warningSoft },
});
