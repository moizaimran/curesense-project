import { useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "react-native";

import { Button } from "@/components/ui";
import { AuthLayout, NumberedSteps } from "@/components/ui/AuthLayout";
import { color, font } from "@/constants/theme";

export default function ForgotPasswordSentScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email: string }>();

  return (
    <AuthLayout
      title="Check your email"
      icon="mail-outline"
      subtitle={
        <>
          If there's an account for <Text style={{ fontFamily: font.semibold, color: color.navy }}>{email}</Text>, we've sent it a
          link to reset your password. It can take a minute to arrive, so check your spam folder too.
        </>
      }
    >
      <NumberedSteps
        steps={[
          "Open the email from CureSense.",
          "Tap Reset password and choose a new one.",
          "Come back here and sign in with your new password.",
        ]}
      />
      <Button label="Back to sign in" onPress={() => router.replace("/" as any)} style={{ minHeight: 54 }} />
    </AuthLayout>
  );
}
