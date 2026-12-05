// "How CureSense works": the explainer linked from the sign-in screen. Plain
// Clinic daylight page on the shared signed-out frame: what it is, what you
// can do with it, the four steps of a consultation, then one way forward.
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { AuthLayout, NumberedSteps } from "@/components/ui/AuthLayout";
import { color, radius, space, type } from "@/constants/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "chatbubble-ellipses-outline",
    title: "Talk through your symptoms",
    body: "Describe how you feel by text or voice. The questions follow what you say, not a fixed form.",
  },
  {
    icon: "document-text-outline",
    title: "Get a report for your doctor",
    body: "Your answers become a short, structured summary a doctor can read in a minute.",
  },
  {
    icon: "scan-outline",
    title: "Add scans and test results",
    body: "Upload an X-ray, CT scan or PDF report and see a plain-language reading next to your summary.",
  },
  {
    icon: "calendar-outline",
    title: "Book the right specialist",
    body: "See which kind of doctor to visit, then book and message them in the app.",
  },
];

const STEPS = [
  "Tell CureSense how you feel, in your own words.",
  "Answer a few follow-up questions.",
  "Read your report and share it with a doctor.",
  "Book an appointment and keep your notes in one place.",
];

export default function ExploreScreen() {
  const router = useRouter();

  return (
    <AuthLayout
      title="How CureSense works"
      subtitle="CureSense helps you describe your symptoms before a visit, so your doctor starts with the full picture."
      onBack={() => router.back()}
    >
      <View style={s.card}>
        {FEATURES.map((f, i) => (
          <View key={f.title} style={[s.feature, i > 0 && s.divider]} accessible accessibilityLabel={`${f.title}. ${f.body}`}>
            <View style={s.icon}>
              <Ionicons name={f.icon} size={22} color={color.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.bodyStrong}>{f.title}</Text>
              <Text style={[type.body, { color: color.inkSoft }]}>{f.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={{ gap: space.sm }}>
        <Text style={type.heading} accessibilityRole="header">A consultation, step by step</Text>
        <NumberedSteps steps={STEPS} />
      </View>

      <View style={s.note}>
        <Ionicons name="shield-checkmark-outline" size={20} color={color.navy} />
        <Text style={[type.body, { flex: 1, color: color.inkSoft }]}>
          CureSense doesn't replace a doctor. Your reports are private and only shared with doctors you choose.
        </Text>
      </View>

      <View style={{ gap: space.sm }}>
        <Button label="Create an account" onPress={() => router.push("/(auth)/register" as any)} />
        <Button label="Back to sign in" variant="ghost" onPress={() => router.back()} />
      </View>
    </AuthLayout>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  feature: { flexDirection: "row", gap: space.md, paddingVertical: space.lg },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  note: {
    flexDirection: "row",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: color.primaryTint,
  },
});
