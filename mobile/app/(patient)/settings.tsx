// =============================================================================
// Patient settings — profile edit, change password, email notifications.
// =============================================================================
import * as Storage from "@/utils/storage";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Notice, ScreenHeader, TextField } from "@/components/ui";
import { color, layout, radius, space, type as t } from "@/constants/theme";
import ProfilePhotoPicker from "@/components/settings/ProfilePhotoPicker";
import { API_URL } from "@/constants/api";
import { passwordProblem, phoneProblem } from "@/utils/settingsRules";

type Prefs = { appointment_updates: boolean; payment_updates: boolean; messages: boolean };

const NOTIFICATION_OPTIONS: { key: keyof Prefs; label: string; hint: string }[] = [
  { key: "appointment_updates", label: "Appointment updates", hint: "When your appointment is confirmed or not approved" },
  { key: "payment_updates", label: "Payment updates", hint: "Receipts, payment checks and refunds" },
  { key: "messages", label: "Doctor messages", hint: "When your doctor replies to you" },
];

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

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [patientId, setPatientId] = useState<string | null>(null);
  const [email, setEmail] = useState("");

  // Profile
  const [name, setName] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [phone, setPhone] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Password
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Notifications
  const [prefs, setPrefs] = useState<Prefs | null>(null);

  // Google-only accounts have no CureSense password to change
  const [hasPassword, setHasPassword] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const pid = await Storage.getItemAsync("patient_id");
        setPatientId(pid);
        const [me, patient, notif] = await Promise.all([
          authed("/api/auth/me"),
          pid ? authed(`/api/patients/${pid}`) : Promise.resolve(null),
          authed("/api/auth/me/notifications"),
        ]);
        setName(me.name ?? "");
        setPhotoUrl(me.photo_url ?? "");
        setEmail(me.email ?? "");
        setHasPassword(me.has_password !== false);
        setPhone(patient?.contact?.phone ?? "");
        setPrefs(notif.email);
      } catch (e: any) {
        setLoadError(e.message ?? "Could not load settings");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function saveProfile() {
    setProfileMsg(null);
    if (!name.trim()) return setProfileMsg({ ok: false, text: "Please enter your name." });
    const phoneErr = phoneProblem(phone);
    if (phoneErr) return setProfileMsg({ ok: false, text: phoneErr });
    setSavingProfile(true);
    try {
      await authed("/api/auth/me", { method: "PATCH", body: JSON.stringify({ name: name.trim() }) });
      if (patientId) {
        await authed(`/api/patients/${patientId}`, { method: "PATCH", body: JSON.stringify({ phone: phone.trim() }) });
      }
      setProfileMsg({ ok: true, text: "Profile saved." });
    } catch (e: any) {
      setProfileMsg({ ok: false, text: e.message ?? "Could not save profile" });
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword() {
    setPwMsg(null);
    if (!current) return setPwMsg({ ok: false, text: "Enter your current password." });
    const problem = passwordProblem(next);
    if (problem) return setPwMsg({ ok: false, text: problem });
    if (next !== confirm) return setPwMsg({ ok: false, text: "The new passwords don't match." });
    if (next === current) return setPwMsg({ ok: false, text: "Choose a password different from your current one." });
    setSavingPw(true);
    try {
      const session = await authed("/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      // Other devices are signed out; this one continues with the new session
      await Storage.saveSession(session);
      setCurrent("");
      setNext("");
      setConfirm("");
      setPwMsg({ ok: true, text: "Password changed. Other devices have been signed out." });
    } catch (e: any) {
      setPwMsg({ ok: false, text: e.message ?? "Could not change password" });
    } finally {
      setSavingPw(false);
    }
  }

  async function togglePref(key: keyof Prefs, value: boolean) {
    if (!prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, [key]: value });
    try {
      const d = await authed("/api/auth/me/notifications", { method: "PATCH", body: JSON.stringify({ email: { [key]: value } }) });
      setPrefs(d.email);
    } catch {
      setPrefs(before);
    }
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.column}>
          <ScreenHeader title="Settings" onBack={() => router.back()} />
        </View>

        <ScrollView
          contentContainerStyle={[s.container, { paddingBottom: insets.bottom + space.xxl }]}
          keyboardShouldPersistTaps="handled"
        >
          {loading ? (
            <ActivityIndicator color={color.primary} style={{ marginTop: 40 }} accessibilityLabel="Loading settings" />
          ) : loadError ? (
            <Notice tone="danger">{loadError}</Notice>
          ) : (
            <>
              <Section title="Profile">
                <ProfilePhotoPicker photoUrl={photoUrl} name={name} onChange={setPhotoUrl} />
                <TextField label="Full name" value={name} onChangeText={setName} placeholder="Your name"
                  maxLength={100} autoCapitalize="words" autoComplete="name" textContentType="name" />
                <TextField label="Phone" value={phone} onChangeText={setPhone} placeholder="03001234567"
                  keyboardType="phone-pad" maxLength={14} autoComplete="tel" textContentType="telephoneNumber" />
                <TextField label="Email" value={email} editable={false} hint="Your email can't be changed here." />
                {profileMsg && <Notice tone={profileMsg.ok ? "success" : "danger"}>{profileMsg.text}</Notice>}
                <Button label="Save profile" onPress={saveProfile} loading={savingProfile} />
              </Section>

              <Section title="Password">
                {!hasPassword ? (
                  <Text style={[t.body, { color: color.muted }]}>
                    You sign in with Google, so there's no CureSense password to change. Manage your password in your Google account.
                  </Text>
                ) : (
                  <>
                    <TextField label="Current password" value={current} onChangeText={setCurrent} secure autoComplete="current-password" textContentType="password" />
                    <TextField label="New password" value={next} onChangeText={setNext} secure autoComplete="new-password" textContentType="newPassword"
                      hint="At least 8 characters, including a letter and a number." />
                    <TextField label="Confirm new password" value={confirm} onChangeText={setConfirm} secure autoComplete="new-password" textContentType="newPassword" />
                    {pwMsg && <Notice tone={pwMsg.ok ? "success" : "danger"}>{pwMsg.text}</Notice>}
                    <Button label="Change password" onPress={changePassword} loading={savingPw} />
                  </>
                )}
              </Section>

              <Section title="Email notifications" note="Security emails, such as verification and password reset, are always sent.">
                {prefs &&
                  NOTIFICATION_OPTIONS.map((o, i) => (
                    <View key={o.key} style={[s.prefRow, i > 0 && s.prefDivider]}>
                      <View style={{ flex: 1 }}>
                        <Text style={t.bodyStrong}>{o.label}</Text>
                        <Text style={t.caption}>{o.hint}</Text>
                      </View>
                      <Switch
                        value={prefs[o.key]}
                        onValueChange={(v) => togglePref(o.key, v)}
                        accessibilityLabel={o.label}
                        trackColor={{ true: color.primary, false: color.lineStrong }}
                        thumbColor={color.onPrimary}
                        ios_backgroundColor={color.lineStrong}
                      />
                    </View>
                  ))}
              </Section>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={[t.heading, { color: color.navy }]} accessibilityRole="header">{title}</Text>
      {!!note && <Text style={t.caption}>{note}</Text>}
      <View style={s.card}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  container: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter, gap: space.xl },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.lg,
  },
  prefRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56 },
  prefDivider: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },
});
