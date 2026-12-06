import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { color, font, layout, radius, space } from "@/constants/theme";

// Always-visible search + the button that opens the advanced filter panel.
export default function ReportSearchBar({
  value,
  onChangeText,
  filtersOpen,
  activeFilterCount,
  onToggleFilters,
  placeholder = "Search your reports, e.g. back pain",
  label = "Search reports",
}: {
  placeholder?: string;
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  filtersOpen: boolean;
  activeFilterCount: number;
  onToggleFilters: () => void;
}) {
  const on = filtersOpen || activeFilterCount > 0;
  const [focused, setFocused] = useState(false); // visual focus ring only
  return (
    <View style={s.row}>
      <View style={[s.search, focused && s.searchFocused]}>
        <Ionicons name="search" size={20} color={focused ? color.primary : color.faint} />
        <TextInput
          style={s.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={color.faint}
          returnKeyType="search"
          autoCorrect={false}
          maxLength={100}
          accessibilityLabel={label}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {value ? (
          <Pressable onPress={() => onChangeText("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
            <Ionicons name="close-circle" size={20} color={color.muted} />
          </Pressable>
        ) : null}
      </View>

      <Pressable
        style={({ pressed }) => [s.filterBtn, on && s.filterBtnOn, pressed && { opacity: 0.85 }]}
        onPress={onToggleFilters}
        accessibilityRole="button"
        accessibilityState={{ expanded: filtersOpen }}
        accessibilityLabel={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`}
      >
        <Ionicons name="options-outline" size={22} color={on ? color.onPrimary : color.navy} />
        {activeFilterCount > 0 && (
          <View style={s.badge}>
            <Text style={s.badgeText}>{activeFilterCount}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  search: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  searchFocused: {
    borderColor: color.primary,
    borderWidth: 2,
    paddingHorizontal: space.md - 1,
    ...(Platform.OS === "web" ? ({ boxShadow: "0 0 0 4px rgba(37, 99, 166, 0.12)" } as object) : {}),
  },
  // The container draws the focus ring, so the browser's own outline is hidden.
  input: {
    flex: 1,
    height: "100%",
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
  },
  filterBtn: {
    width: 48,
    height: 48,
    minWidth: layout.tapTarget,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  filterBtnOn: { backgroundColor: color.navy, borderColor: color.navy },
  badge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: color.bg,
  },
  badgeText: { fontFamily: font.bold, fontSize: 12, color: color.onPrimary },
});
