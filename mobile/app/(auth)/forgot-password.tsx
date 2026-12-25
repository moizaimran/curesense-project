import { useRouter } from "expo-router";
import { useState } from "react";
import { useAutoError } from "@/utils/useAutoMessage";
import { Pressable, Text } from "react-native";

import { Button, Notice, TextField } from "@/components/ui";
import { AuthLayout } from "@/components/ui/AuthLayout";
import { color, layout, type } from "@/constants/theme";

import { API_URL } from "@/constants/api";


const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordScreen() {
  const router = useRouter();

  const [email, setEmail]     = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useAutoError();

  async function handleSubmit() {
    const trimmed = email.trim();
    if (!trimmed)               { setError("Email is required.");               return; }
    if (!EMAIL_RE.test(trimmed)) { setError("Enter a valid email address."); return; }

    setError("");
    setLoading(true);
    try {
      const res  = await fetch(`${API_URL}/api/auth/forgot-password`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ email: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "Something went wrong."); return; }

      // Always show confirmation — server hides whether account exists (anti-enumeration)
      // Firebase sends the reset link directly to the user's email; no OTP screen needed.
      router.replace({ pathname: "/(auth)/forgot-password-sent" as any, params: { email: trimmed } });
    } catch {
      setError("Could not connect to the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter the email you use for CureSense. If there's an account, we'll email you a link to set a new password."
      icon="key-outline"
      onBack={() => router.back()}
      footer={
        <>
          <Text style={[type.body, { color: color.muted }]}>Remembered it?</Text>
          <Pressable onPress={() => router.back()} accessibilityRole="link" style={{ minHeight: layout.tapTarget, justifyContent: "center" }}>
            <Text style={[type.bodyStrong, { color: color.primary }]}>Sign in</Text>
          </Pressable>
        </>
      }
    >
      <TextField
        label="Email"
        icon="mail-outline"
        value={email}
        onChangeText={(v) => { setEmail(v); setError(""); }}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={handleSubmit}
      />
      {!!error && <Notice>{error}</Notice>}
      <Button label="Send reset link" onPress={handleSubmit} loading={loading} style={{ minHeight: 54 }} />
    </AuthLayout>
  );
}
