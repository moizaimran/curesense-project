import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text } from "react-native";

import { Button, Notice } from "@/components/ui";
import { AuthLayout, NumberedSteps } from "@/components/ui/AuthLayout";
import { API_URL } from "@/constants/api";
import { color, font } from "@/constants/theme";

export default function VerifyEmailScreen() {
  const router  = useRouter();
  const { email } = useLocalSearchParams<{ email: string }>();

  const [resending, setResending] = useState(false);
  const [feedback, setFeedback]   = useState("");
  const [isError, setIsError]     = useState(false);
  const dismissTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => { if (dismissTimer.current) clearTimeout(dismissTimer.current); }, []);

  const showFeedback = useCallback((text: string, error: boolean) => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    setIsError(error);
    setFeedback(text);
    dismissTimer.current = setTimeout(() => setFeedback(""), error ? 5000 : 4000);
  }, []);

  async function handleResend() {
    setResending(true);
    setFeedback("");
    try {
      const res  = await fetch(`${API_URL}/api/auth/resend-verification`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showFeedback(data.error ?? "Could not resend link.", true); return; }
      showFeedback("If your account still needs verifying, a new link is on its way to your inbox.", false);
    } catch {
      showFeedback("Could not connect to the server.", true);
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthLayout
      title="Verify your email"
      icon="mail-unread-outline"
      subtitle={
        <>
          We sent a verification link to <Text style={{ fontFamily: font.semibold, color: color.navy }}>{email}</Text>. You need to
          verify it before you can sign in.
        </>
      }
    >
      <NumberedSteps
        steps={[
          "Open the email from CureSense.",
          "Tap Verify email in the message.",
          "Come back here and sign in.",
        ]}
      />
      {!!feedback && <Notice tone={isError ? "danger" : "success"}>{feedback}</Notice>}
      <Button label="Back to sign in" onPress={() => router.replace("/" as any)} style={{ minHeight: 54 }} />
      <Button label="Send the link again" variant="ghost" onPress={handleResend} loading={resending} />
    </AuthLayout>
  );
}
