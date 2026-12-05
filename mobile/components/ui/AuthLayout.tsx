// Shared frame for the signed-out screens (forgot password, verify email,
// complete profile, register): back button, big left-aligned title, one short
// line of context, then the form. Matches the sign-in screen at "/".
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { color, font, layout, radius, space, type } from "@/constants/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function AuthLayout({
  title,
  subtitle,
  icon,
  onBack,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: IconName;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={s.root}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          contentContainerStyle={[s.container, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xxl }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {onBack ? (
            <Pressable onPress={onBack} style={s.back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6}>
              <Ionicons name="chevron-back" size={26} color={color.navy} />
            </Pressable>
          ) : (
            <View style={{ height: layout.tapTarget }} />
          )}

          {icon && (
            <View style={s.icon}>
              <Ionicons name={icon} size={28} color={color.primary} />
            </View>
          )}

          <Text style={[type.display, { fontSize: 30, lineHeight: 36 }]} accessibilityRole="header">
            {title}
          </Text>
          {!!subtitle && (
            <Text style={[type.body, { color: color.inkSoft, fontSize: 17, lineHeight: 25, marginTop: space.sm }]}>
              {subtitle}
            </Text>
          )}

          <View style={s.body}>{children}</View>

          {footer && <View style={s.footer}>{footer}</View>}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  container: { flexGrow: 1, paddingHorizontal: space.xl, width: "100%", maxWidth: 520, alignSelf: "center" },
  back: { width: layout.tapTarget, height: layout.tapTarget, marginLeft: -12, justifyContent: "center", alignItems: "center", marginBottom: space.lg },
  icon: {
    width: 60, height: 60, borderRadius: radius.lg, backgroundColor: color.primarySoft,
    alignItems: "center", justifyContent: "center", marginBottom: space.lg,
  },
  body: { gap: space.lg, marginTop: space.xl },
  footer: { marginTop: space.xl, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: space.xs },
});

// A short numbered list for "what happens next" (a real sequence of steps).
export function NumberedSteps({ steps }: { steps: string[] }) {
  return (
    <View style={st.card}>
      {steps.map((step, i) => (
        <View key={i} style={st.step} accessible accessibilityLabel={`Step ${i + 1}: ${step}`}>
          <View style={st.num}>
            <Text style={st.numText}>{i + 1}</Text>
          </View>
          <Text style={[type.body, { flex: 1 }]}>{step}</Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md },
  step: { flexDirection: "row", alignItems: "center", gap: space.md },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.navy, alignItems: "center", justifyContent: "center" },
  numText: { fontFamily: font.bold, color: color.onPrimary, fontSize: 14 },
});
