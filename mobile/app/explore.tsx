// CureSense landing/explainer — linked from the sign-in screen.
// Hero → video → feature grid → steps → reassurance → CTAs.
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui";
import { color, font, layout, radius, shadow, space, type } from "@/constants/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "chatbubble-ellipses-outline",
    title: "Talk through your symptoms",
    body: "Text or voice — the questions follow what you say.",
  },
  {
    icon: "document-text-outline",
    title: "Report for your doctor",
    body: "A structured summary a doctor can read in a minute.",
  },
  {
    icon: "scan-outline",
    title: "Upload scans & tests",
    body: "X-ray, CT or PDF — get a plain-language reading.",
  },
  {
    icon: "calendar-outline",
    title: "Book the right specialist",
    body: "See which doctor to visit and book in the app.",
  },
];

const STEPS = [
  { n: "01", title: "Describe how you feel", body: "In your own words, by voice or text." },
  { n: "02", title: "Answer follow-up questions", body: "Usually 5–10, depending on your symptoms." },
  { n: "03", title: "Review your report", body: "Read the summary and share it with a doctor." },
  { n: "04", title: "Book your appointment", body: "Connect with the right specialist in the app." },
];

export default function ExploreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Hero ──────────────────────────────────────────────────────── */}
        <LinearGradient
          colors={[color.navyDeep, color.navy, "#1A5490"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.hero, { paddingTop: insets.top + space.md }]}
        >
          {/* Back button lives inside the hero */}
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [s.back, pressed && { backgroundColor: "rgba(255,255,255,0.12)" }]}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={6}
          >
            <Ionicons name="chevron-back" size={22} color="rgba(255,255,255,0.9)" />
          </Pressable>

          <View style={s.heroBody}>
            {/* Badge */}
            <View style={s.heroBadge}>
              <Ionicons name="sparkles" size={12} color={color.navy} />
              <Text style={s.heroBadgeText}>AI-powered health companion</Text>
            </View>

            <Text style={s.heroH1}>Your health journey,{"\n"}made clearer.</Text>

            <Text style={s.heroLead}>
              Describe your symptoms before a visit so your doctor starts with the full picture.
            </Text>

            {/* Trust indicators */}
            <View style={s.heroTrust}>
              <View style={s.trustPill}>
                <Ionicons name="lock-closed" size={12} color="rgba(255,255,255,0.8)" />
                <Text style={s.trustText}>Reports private to your doctor</Text>
              </View>
              <View style={s.trustPill}>
                <Ionicons name="mic-outline" size={12} color="rgba(255,255,255,0.8)" />
                <Text style={s.trustText}>Voice or text</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        <View style={s.page}>
          {/* ── Video ───────────────────────────────────────────────────── */}
          <View>
            <Text style={s.eyebrow}>Walkthrough</Text>
            <Text style={s.sectionTitle}>See CureSense in action</Text>
          </View>

          <Pressable
            style={({ pressed }) => [s.videoWrap, pressed && { opacity: 0.88 }]}
            onPress={() => Linking.openURL("https://youtu.be/09Rd6H7CiMo")}
            accessible
            accessibilityRole="button"
            accessibilityLabel="Watch CureSense walkthrough on YouTube"
          >
            <LinearGradient
              colors={[color.navy, color.primaryPressed]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={s.video}
            >
              <Image
                source={require("@/assets/images/explore-video.jpg")}
                style={s.videoPhoto}
                resizeMode="cover"
              />
              <View style={s.videoShade} />
              <View style={s.playBtn}>
                <Ionicons name="play" size={26} color={color.onPrimary} style={{ marginLeft: 3 }} />
              </View>
              <View style={s.videoLabel}>
                <Ionicons name="logo-youtube" size={14} color="rgba(255,255,255,0.9)" />
                <Text style={s.videoLabelText}>Watch on YouTube</Text>
              </View>
            </LinearGradient>
          </Pressable>

          {/* ── Features ────────────────────────────────────────────────── */}
          <View>
            <Text style={s.eyebrow}>Features</Text>
            <Text style={s.sectionTitle}>Everything you need</Text>
          </View>

          <View style={s.featureGrid}>
            {FEATURES.map((f) => (
              <View key={f.title} style={[s.featureCard, shadow]}>
                <View style={s.featureIcon}>
                  <Ionicons name={f.icon} size={22} color={color.primary} />
                </View>
                <Text style={s.featureTitle}>{f.title}</Text>
                <Text style={s.featureBody}>{f.body}</Text>
              </View>
            ))}
          </View>

          {/* ── Steps ───────────────────────────────────────────────────── */}
          <View>
            <Text style={s.eyebrow}>How it works</Text>
            <Text style={s.sectionTitle}>From symptom to doctor in minutes</Text>
          </View>

          <View style={[s.stepsCard, shadow]}>
            {STEPS.map((step, i) => (
              <View key={step.n} style={[s.step, i < STEPS.length - 1 && s.stepBorder]}>
                <View style={s.stepLeft}>
                  <View style={s.stepNum}>
                    <Text style={s.stepNumText}>{step.n}</Text>
                  </View>
                  {i < STEPS.length - 1 && <View style={s.stepLine} />}
                </View>
                <View style={s.stepContent}>
                  <Text style={type.bodyStrong}>{step.title}</Text>
                  <Text style={[type.body, { color: color.inkSoft, marginTop: 2 }]}>{step.body}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* ── Reassurance note ────────────────────────────────────────── */}
          <View style={s.note}>
            <View style={s.noteIcon}>
              <Ionicons name="shield-checkmark-outline" size={20} color={color.navy} />
            </View>
            <Text style={[type.body, { flex: 1, color: color.inkSoft, lineHeight: 21 }]}>
              CureSense supports your care — it doesn't replace a qualified doctor. Your reports are
              private and only shared with doctors you choose.
            </Text>
          </View>

          {/* ── CTAs ────────────────────────────────────────────────────── */}
          <View style={s.ctas}>
            <Button
              label="Create an account"
              icon="person-add-outline"
              onPress={() => router.push("/(auth)/register" as any)}
              style={s.ctaPrimary}
            />
            <Button
              label="Back to sign in"
              variant="ghost"
              onPress={() => router.back()}
            />
          </View>

          <Text style={[type.caption, { textAlign: "center" }]}>
            Photo: Vitaly Gariev · Unsplash
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },

  // ── Hero
  hero: {
    paddingHorizontal: layout.gutter,
    paddingBottom: space.xxl + space.md,
  },
  back: {
    width: layout.tapTarget,
    height: layout.tapTarget,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -space.sm,
  },
  heroBody: { gap: space.lg, marginTop: space.md },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  heroBadgeText: { fontFamily: font.semibold, fontSize: 12, color: color.navy, letterSpacing: 0.1 },
  heroH1: {
    fontFamily: font.extrabold,
    fontSize: 32,
    lineHeight: 38,
    color: "#FFFFFF",
    letterSpacing: -0.5,
  },
  heroLead: {
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 24,
    color: "rgba(255,255,255,0.80)",
    marginTop: -space.sm,
  },
  heroTrust: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: -space.sm },
  trustPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  trustText: { fontFamily: font.regular, fontSize: 12, color: "rgba(255,255,255,0.85)" },

  // ── Page content
  page: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.xl,
    gap: space.xl,
    maxWidth: 560,
    alignSelf: "center",
    width: "100%",
  },

  eyebrow: {
    fontFamily: font.semibold,
    fontSize: 12,
    letterSpacing: 0.8,
    color: color.primary,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  sectionTitle: {
    fontFamily: font.bold,
    fontSize: 20,
    lineHeight: 26,
    color: color.navy,
    letterSpacing: -0.2,
  },

  // ── Video
  videoWrap: { borderRadius: radius.lg, overflow: "hidden", ...shadow },
  video: {
    aspectRatio: 16 / 9,
    alignItems: "center",
    justifyContent: "center",
  },
  videoPhoto: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  videoShade: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(12,40,67,0.52)",
  },
  playBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 5,
    borderColor: "rgba(255,255,255,0.20)",
  },
  videoLabel: {
    position: "absolute",
    left: space.md,
    bottom: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  videoLabelText: { fontFamily: font.semibold, fontSize: 12, color: "#FFFFFF" },

  // ── Feature grid
  featureGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  featureCard: {
    width: "47.5%",
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.sm,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  featureTitle: { fontFamily: font.semibold, fontSize: 14, lineHeight: 19, color: color.navy },
  featureBody: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: color.inkSoft },

  // ── Steps
  stepsCard: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  step: { flexDirection: "row", gap: space.md, paddingVertical: space.lg },
  stepBorder: { borderBottomWidth: 1, borderBottomColor: color.line },
  stepLeft: { alignItems: "center", width: 32 },
  stepNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: color.navy,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: { fontFamily: font.bold, fontSize: 12, color: color.onPrimary, letterSpacing: 0.5 },
  stepLine: { flex: 1, width: 2, backgroundColor: color.primaryTint, marginVertical: 4, minHeight: 10 },
  stepContent: { flex: 1, justifyContent: "center" },

  // ── Note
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
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },

  // ── CTAs
  ctas: { gap: space.sm },
  ctaPrimary: { minHeight: 54 },
});
