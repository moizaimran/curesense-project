import { Ionicons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, TouchableOpacity } from "react-native";

import { STATUS_TABS } from "@/utils/reportFilters";

// Horizontally scrolling segmented control with a live count per tab.
// Defaults to the Health Reports status tabs; other screens pass their own.
export default function StatusTabs<K extends string>({
  value,
  counts,
  onChange,
  tabs = STATUS_TABS as unknown as { key: K; label: string; icon: string }[],
}: {
  value: K;
  counts: Partial<Record<K, number>>;
  onChange: (v: K) => void;
  tabs?: { key: K; label: string; icon: string }[];
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row} accessibilityRole="tablist">
      {tabs.map((t) => {
        const active = value === t.key;
        const n = counts[t.key] ?? 0;
        return (
          <TouchableOpacity
            key={t.key}
            style={[s.tab, active && s.tabActive]}
            onPress={() => onChange(t.key)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${t.label}, ${n}`}
          >
            <Ionicons name={t.icon as any} size={14} color={active ? "#fff" : "rgba(255,255,255,0.55)"} />
            <Text style={[s.label, active && s.labelActive]}>{t.label}</Text>
            <Text style={[s.count, active && s.countActive]}>{n}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { gap: 8, paddingBottom: 2 },
  tab: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9, paddingHorizontal: 13,
    borderRadius: 13, borderWidth: 1, borderColor: "rgba(96,165,250,0.18)", backgroundColor: "rgba(255,255,255,0.04)",
  },
  tabActive: { backgroundColor: "#2563EB", borderColor: "#3B82F6" },
  label: { color: "rgba(255,255,255,0.65)", fontSize: 13, fontWeight: "700" },
  labelActive: { color: "#fff" },
  count: {
    color: "#93C5FD", fontSize: 11, fontWeight: "800", minWidth: 20, textAlign: "center",
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, backgroundColor: "rgba(37,99,235,0.18)", overflow: "hidden",
  },
  countActive: { color: "#fff", backgroundColor: "rgba(255,255,255,0.22)" },
});
