// "How CureSense works": the explainer linked from the sign-in screen.
// Top bar with Back, a short intro, the walkthrough video area, what the app
// does, the consultation steps, a reassurance note and the two existing ways
// forward (create an account / back to sign in). Presentation only.
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui";
import { color, font, layout, radius, shadow, space, type } from "@/constants/theme";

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
  const insets = useSafeAreaInsets();

  return (
    <View style={s.root}>
      <StatusBar style="dark" />

      {/* Top app bar */}
      <View style={[s.bar, { paddingTop: insets.top + space.sm }]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [s.back, pressed && { backgroundColor: color.primarySoft }]}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
        >
          <Ionicons name="chevron-back" size={24} color={color.navy} />
        </Pressable>
        <Text style={s.barTitle} accessibilityRole="header">How CureSense works</Text>
        <View style={{ width: layout.tapTarget }} />
      </View>

      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Intro */}
        <View style={s.intro}>
          <View style={s.introBadge}>
            <Ionicons name="sparkles-outline" size={14} color={color.primary} />
            <Text style={s.introBadgeText}>Getting started</Text>
          </View>
          <Text style={s.h1}>A simple guide to getting started</Text>
          <Text style={s.lead}>
            CureSense helps you describe your symptoms before a visit, so your doctor starts with the full picture.
          </Text>
        </View>

        {/* Walkthrough video area (asset not ready yet: poster only) */}
        <View style={s.videoWrap} accessible accessibilityLabel="Walkthrough video, coming soon">
          <LinearGradient colors={[color.navy, color.primaryPressed]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.video}>
            <Image source={require("@/assets/images/explore-video.jpg")} style={s.videoPhoto} resizeMode="cover" />
            <View style={s.videoShade} />
            <View style={s.play}>
              <Ionicons name="play" size={28} color={color.onPrimary} style={{ marginLeft: 3 }} />
            </View>
            <View style={s.soon}>
              <Text style={s.soonText}>Video coming soon</Text>
            </View>
          </LinearGradient>
        </View>
        <View style={{ gap: 2 }}>
          <Text style={type.heading}>Getting started with CureSense</Text>
          <Text style={[type.body, { color: color.faint }]}>
            A short tour from your first consultation to booking a doctor.
          </Text>
        </View>

        {/* What you can do */}
        <Text style={s.sectionTitle} accessibilityRole="header">What you can do</Text>
        <View style={s.card}>
          {FEATURES.map((f, i) => (
            <View key={f.title} style={[s.feature, i > 0 && s.divider]} accessible accessibilityLabel={`${f.title}. ${f.body}`}>
              <View style={s.icon}>
                <Ionicons name={f.icon} size={22} color={color.primary} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={type.bodyStrong}>{f.title}</Text>
                <Text style={[type.body, { color: color.inkSoft }]}>{f.body}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Steps */}
        <Text style={s.sectionTitle} accessibilityRole="header">A consultation, step by step</Text>
        <View style={s.steps}>
          {STEPS.map((step, i) => (
            <View key={i} style={s.step} accessible accessibilityLabel={`Step ${i + 1}: ${step}`}>
              <View style={s.rail}>
                <View style={s.num}>
                  <Text style={s.numText}>{i + 1}</Text>
                </View>
                {i < STEPS.length - 1 && <View style={s.railLine} />}
              </View>
              <Text style={[type.body, s.stepText]}>{step}</Text>
            </View>
          ))}
        </View>

        {/* Reassurance */}
        <View style={s.note}>
          <View style={s.noteIcon}>
            <Ionicons name="shield-checkmark-outline" size={20} color={color.navy} />
          </View>
          <Text style={[type.body, { flex: 1, color: color.inkSoft }]}>
            CureSense doesn't replace a doctor. Your reports are private and only shared with doctors you choose.
          </Text>
        </View>

        {/* Ways forward (unchanged actions) */}
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <Button label="Create an account" onPress={() => router.push("/(auth)/register" as any)} />
          <Button label="Back to sign in" variant="ghost" onPress={() => router.back()} />
        </View>
        <Text style={[type.caption, { textAlign: "center", fontSize: 12 }]}>
          Photo: Vitaly Gariev on Unsplash
        </Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },

  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.sm,
    paddingBottom: space.sm,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  back: {
    width: layout.tapTarget,
    height: layout.tapTarget,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  barTitle: { fontFamily: font.semibold, fontSize: 18, lineHeight: 24, color: color.navy },

  content: {
    paddingHorizontal: space.lg + 4,
    paddingTop: space.xl,
    gap: space.lg,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },

  intro: { gap: space.sm },
  introBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryLine,
  },
  introBadgeText: { fontFamily: font.semibold, fontSize: 13, color: color.primary },
  h1: { fontFamily: font.bold, fontSize: 26, lineHeight: 32, color: color.navy, letterSpacing: -0.3 },
  lead: { ...type.body, fontSize: 16, lineHeight: 24, color: color.inkSoft },

  videoWrap: { borderRadius: radius.lg, ...shadow },
  video: {
    aspectRatio: 16 / 9,
    borderRadius: radius.lg,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  videoPhoto: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  videoShade: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(12,40,67,0.50)" },
  play: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 6,
    borderColor: "rgba(255,255,255,0.18)",
  },
  soon: {
    position: "absolute",
    left: space.md,
    bottom: space.md,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  soonText: { fontFamily: font.semibold, fontSize: 13, color: color.onPrimary },

  sectionTitle: { fontFamily: font.semibold, fontSize: 19, lineHeight: 25, color: color.navy, marginTop: space.sm },

  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
    ...shadow,
  },
  feature: { flexDirection: "row", gap: space.md, paddingVertical: space.lg },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
  icon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },

  steps: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    ...shadow,
  },
  step: { flexDirection: "row", gap: space.md },
  rail: { alignItems: "center", width: 30 },
  num: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: color.navy,
    alignItems: "center",
    justifyContent: "center",
  },
  numText: { fontFamily: font.bold, color: color.onPrimary, fontSize: 14 },
  railLine: { flex: 1, width: 2, backgroundColor: color.primaryTint, marginVertical: 4, minHeight: 14 },
  stepText: { flex: 1, paddingTop: 4, paddingBottom: space.md },

  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryLine,
  },
  noteIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
});
