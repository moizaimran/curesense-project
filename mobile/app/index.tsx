import { Ionicons } from "@expo/vector-icons";
// GoogleSignin disabled in Expo Go — requires native build (npx expo run:ios)
// import { GoogleSignin, statusCodes } from "@react-native-google-signin/google-signin";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, useEffect } from "react";
import * as Storage from "@/utils/storage";

// GoogleSignin.configure({ ... });
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Notice, TextField } from "@/components/ui";
import { color, font, layout, radius, space, type } from "@/constants/theme";
import { signInWithGoogleToken, signInWithPassword } from "@/utils/auth";

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [email, setEmail]         = useState("");
  const [password, setPassword]   = useState("");
  const [error, setError]         = useState("");
  const [loading, setLoading]     = useState(false);
  const [gLoading, setGLoading]   = useState(false);

  // If a session is already stored, skip the login form and go straight in.
  // This handles the case where the app opens to the login screen but the
  // user is already authenticated (e.g. navigation state was reset).
  useEffect(() => {
    Storage.getItemAsync("refresh_token").then((rt) => {
      if (rt) router.replace("/(patient)/profile" as any);
    });
  }, []);

  function handleGoogleSignIn() {
    setError("Google Sign-In unavailable in Expo Go. Use email/password or run a dev build.");
  }

  async function handleGoogleToken(idToken: string) {
    setGLoading(true);
    setError("");
    try {
      const result = await signInWithGoogleToken(idToken);
      if (!result.ok) { setError("error" in result ? result.error : "Google sign-in failed."); return; }
      router.replace((result.profileComplete ? "/(patient)/profile" : "/(auth)/complete-profile") as any);
    } finally {
      setGLoading(false);
    }
  }

  async function handleLogin() {
    if (!email.trim())    { setError("Email is required.");    return; }
    if (!password.trim()) { setError("Password is required."); return; }
    setError("");
    setLoading(true);
    try {
      const result = await signInWithPassword(email, password);
      if (result.ok) {
        router.replace("/(patient)/profile" as any);
      } else if (result.unverified) {
        router.push({ pathname: "/(auth)/verify-email" as any, params: { email: email.trim() } });
      } else {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={s.root}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          contentContainerStyle={[s.container, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xxl }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand: plain and confident, like a clinic's front desk sign */}
          <View style={s.brand}>
            <View style={s.mark}>
              <Ionicons name="pulse" size={26} color={color.onPrimary} />
            </View>
            <Text style={s.wordmark}>CureSense</Text>
          </View>

          <Text style={[type.display, { fontSize: 32, lineHeight: 38, marginTop: space.xxl }]} accessibilityRole="header">
            Sign in
          </Text>
          <Text style={[type.body, { color: color.inkSoft, fontSize: 17, lineHeight: 25, marginTop: space.xs }]}>
            See your consultations, reports and appointments.
          </Text>

          <View style={s.form}>
            <TextField
              label="Email"
              icon="mail-outline"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
            />
            <TextField
              label="Password"
              icon="lock-closed-outline"
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              secure
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
            />
            <Pressable
              style={s.forgot}
              onPress={() => router.push("/(auth)/forgot-password" as any)}
              accessibilityRole="link"
              hitSlop={6}
            >
              <Text style={[type.bodyStrong, { color: color.primary }]}>Forgot password?</Text>
            </Pressable>

            {!!error && <Notice>{error}</Notice>}

            <Button label="Sign in" onPress={handleLogin} loading={loading} style={{ minHeight: 54 }} />
          </View>

          <View style={s.divider}>
            <View style={s.line} />
            <Text style={type.caption}>or</Text>
            <View style={s.line} />
          </View>

          <Pressable
            style={({ pressed }) => [s.google, pressed && { backgroundColor: color.surfaceAlt }, gLoading && { opacity: 0.5 }]}
            disabled={gLoading}
            onPress={handleGoogleSignIn}
            accessibilityRole="button"
          >
            {gLoading ? (
              <ActivityIndicator color={color.navy} />
            ) : (
              <>
                <Ionicons name="logo-google" size={20} color={color.navy} />
                <Text style={type.bodyStrong}>Continue with Google</Text>
              </>
            )}
          </Pressable>

          <View style={s.register}>
            <Text style={[type.body, { color: color.muted }]}>New to CureSense?</Text>
            <Button label="Create an account" variant="secondary" onPress={() => router.push("/(auth)/register" as any)} />
          </View>

          <Pressable
            style={s.explore}
            onPress={() => router.push("/explore" as any)}
            accessibilityRole="link"
          >
            <Text style={[type.body, { color: color.primary }]}>How CureSense works</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  container: { flexGrow: 1, paddingHorizontal: space.xl, width: "100%", maxWidth: 480, alignSelf: "center" },

  brand: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: color.navy, alignItems: "center", justifyContent: "center" },
  wordmark: { fontFamily: font.bold, fontSize: 24, color: color.navy, letterSpacing: -0.3 },

  form: { gap: space.lg, marginTop: space.xl },
  forgot: { alignSelf: "flex-start", marginTop: -space.sm, minHeight: layout.tapTarget, justifyContent: "center" },

  divider: { flexDirection: "row", alignItems: "center", gap: space.md, marginVertical: space.xl },
  line: { flex: 1, height: 1, backgroundColor: color.line },

  google: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    minHeight: 54,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },

  register: { marginTop: space.xxl, gap: space.sm },
  explore: { alignSelf: "center", minHeight: layout.tapTarget, justifyContent: "center", marginTop: space.lg },
});
