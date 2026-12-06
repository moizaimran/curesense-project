import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { color, font, layout, radius, space, type } from "@/constants/theme";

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
        <Pressable
          key={c.key}
          style={({ pressed }) => [s.chip, pressed && { backgroundColor: color.primaryTint }]}
          onPress={() => onRemove(c)}
          accessibilityRole="button"
          accessibilityLabel={`Remove filter ${c.label}`}
        >
          <Text style={s.chipText} numberOfLines={1}>{c.label}</Text>
          <Ionicons name="close" size={16} color={color.navy} />
        </Pressable>
      ))}
      <Pressable onPress={onClearAll} style={s.clear} accessibilityRole="button">
        <Text style={[type.bodyStrong, { color: color.primary }]}>Clear all</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, marginTop: space.md },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "100%",
    minHeight: 36,
    paddingLeft: space.md,
    paddingRight: 10,
    borderRadius: radius.pill,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryLine,
  },
  chipText: { ...type.label, fontFamily: font.semibold, color: color.navy, flexShrink: 1 },
  clear: { minHeight: layout.tapTarget, justifyContent: "center", paddingHorizontal: space.sm },
});
