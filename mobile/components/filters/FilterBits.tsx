// Shared building blocks for the patient filter panels (Reports, Appointments, Scans).
import { Ionicons } from "@expo/vector-icons";
import { ReactNode } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

export function Pill({ label, hint, icon, active, onPress }: {
  label: string; hint?: string; icon?: string; active: boolean; onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[s.pill, active && s.pillActive]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      {active ? <Ionicons name="checkmark" size={14} color="#fff" />
        : icon ? <Ionicons name={icon as any} size={14} color="rgba(255,255,255,0.6)" /> : null}
      <View>
        <Text style={[s.pillText, active && s.pillTextActive]}>{label}</Text>
        {hint ? <Text style={[s.pillHint, active && s.pillHintActive]}>{hint}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

export function Group({ icon, title, children, below }: {
  icon: string; title: string; children: ReactNode; below?: ReactNode;
}) {
  return (
    <View style={s.group}>
      <View style={s.groupHead}>
        <View style={s.groupIcon}>
          <Ionicons name={icon as any} size={14} color="#60A5FA" />
        </View>
        <Text style={s.groupTitle}>{title}</Text>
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
      <TouchableOpacity style={s.reset} onPress={onReset} accessibilityRole="button">
        <Ionicons name="refresh-outline" size={15} color="#FCA5A5" />
        <Text style={s.resetText}>Reset all filters</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    marginTop: 12, padding: 16, gap: 16, borderRadius: 20, borderWidth: 1,
    borderColor: "rgba(96,165,250,0.16)", backgroundColor: "rgba(9,20,56,0.85)",
  },
  group: { gap: 10 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  groupIcon: {
    width: 26, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(37,99,235,0.15)", borderWidth: 1, borderColor: "rgba(96,165,250,0.22)",
  },
  groupTitle: { color: "#fff", fontSize: 14, fontWeight: "800" },
  pillWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingVertical: 9, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)",
  },
  pillActive: { backgroundColor: "#2563EB", borderColor: "#3B82F6" },
  pillText: { color: "rgba(255,255,255,0.75)", fontSize: 13, fontWeight: "700" },
  pillTextActive: { color: "#fff" },
  pillHint: { color: "rgba(255,255,255,0.4)", fontSize: 10.5, marginTop: 1 },
  pillHintActive: { color: "#DBEAFE" },
  reset: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8 },
  resetText: { color: "#FCA5A5", fontWeight: "800", fontSize: 13 },
});
