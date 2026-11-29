import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

// Applied filters as removable chips + "Clear all". Works with any chip shape
// that has a key and a label (Reports, Appointments, Scans).
export default function FilterChips<C extends { key: string; label: string }>({
  chips,
  onRemove,
  onClearAll,
}: {
  chips: C[];
  onRemove: (chip: C) => void;
  onClearAll: () => void;
}) {
  if (!chips.length) return null;
  return (
    <View style={s.wrap}>
      {chips.map((c) => (
        <TouchableOpacity
          key={c.key}
          style={s.chip}
          onPress={() => onRemove(c)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Remove filter ${c.label}`}
        >
          <Text style={s.chipText} numberOfLines={1}>{c.label}</Text>
          <Ionicons name="close" size={13} color="#93C5FD" />
        </TouchableOpacity>
      ))}
      <TouchableOpacity onPress={onClearAll} style={s.clear} accessibilityRole="button">
        <Ionicons name="refresh-outline" size={13} color="#FCA5A5" />
        <Text style={s.clearText}>Clear all</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%",
    paddingVertical: 6, paddingLeft: 11, paddingRight: 8, borderRadius: 20,
    backgroundColor: "rgba(37,99,235,0.16)", borderWidth: 1, borderColor: "rgba(96,165,250,0.35)",
  },
  chipText: { color: "#BFDBFE", fontSize: 12, fontWeight: "700", flexShrink: 1 },
  clear: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6, paddingHorizontal: 10 },
  clearText: { color: "#FCA5A5", fontSize: 12, fontWeight: "800" },
});
