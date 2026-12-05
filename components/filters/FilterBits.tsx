// Shared building blocks for the patient filter panels (Reports, Appointments, Scans).
import { Ionicons } from "@expo/vector-icons";
import { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { color, font, layout, radius, space, type } from "@/constants/theme";

export function Pill({ label, hint, icon, active, onPress }: {
  label: string; hint?: string; icon?: string; active: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [s.pill, active && s.pillActive, pressed && !active && { backgroundColor: color.surfaceAlt }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      {active ? <Ionicons name="checkmark" size={18} color={color.onPrimary} />
        : icon ? <Ionicons name={icon as any} size={18} color={color.muted} /> : null}
      <View>
        <Text style={[s.pillText, active && s.pillTextActive]}>{label}</Text>
        {hint ? <Text style={[s.pillHint, active && s.pillHintActive]}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Group({ icon, title, children, below }: {
  icon: string; title: string; children: ReactNode; below?: ReactNode;
}) {
  return (
    <View style={s.group}>
      <View style={s.groupHead}>
        <Ionicons name={icon as any} size={18} color={color.muted} />
        <Text style={type.bodyStrong} accessibilityRole="header">{title}</Text>
      </View>
      <View style={s.pillWrap}>{children}</View>
      {below}
    </View>
  );
}

export function PanelShell({ children, onReset }: { children: ReactNode; onReset: () => void }) {
  return (
    <View style={s.panel}>
      {children}
      <Pressable style={s.reset} onPress={onReset} accessibilityRole="button">
        <Ionicons name="refresh" size={18} color={color.primary} />
        <Text style={[type.bodyStrong, { color: color.primary }]}>Reset all filters</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    marginTop: space.md,
    padding: space.lg,
    gap: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  group: { gap: space.sm },
  groupHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  pillWrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: layout.tapTarget,
    paddingVertical: 6,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  pillActive: { backgroundColor: color.navy, borderColor: color.navy },
  pillText: { ...type.body, fontFamily: font.medium, color: color.inkSoft },
  pillTextActive: { color: color.onPrimary, fontFamily: font.semibold },
  pillHint: { ...type.caption },
  pillHintActive: { color: color.primaryTint },
  reset: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: layout.tapTarget, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.sm },
});
