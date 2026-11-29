import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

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
  return (
    <View style={s.row}>
      <View style={s.search}>
        <Ionicons name="search-outline" size={17} color="rgba(255,255,255,0.45)" />
        <TextInput
          style={s.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="rgba(255,255,255,0.32)"
          returnKeyType="search"
          autoCorrect={false}
          maxLength={100}
          accessibilityLabel={label}
        />
        {value ? (
          <TouchableOpacity onPress={() => onChangeText("")} accessibilityLabel="Clear search" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={17} color="rgba(255,255,255,0.4)" />
          </TouchableOpacity>
        ) : null}
      </View>

      <TouchableOpacity
        style={[s.filterBtn, (filtersOpen || activeFilterCount > 0) && s.filterBtnActive]}
        onPress={onToggleFilters}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ expanded: filtersOpen }}
        accessibilityLabel={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`}
      >
        <Ionicons name="options-outline" size={19} color="#fff" />
        {activeFilterCount > 0 && (
          <View style={s.badge}>
            <Text style={s.badgeText}>{activeFilterCount}</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  search: {
    flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 48,
    borderRadius: 15, borderWidth: 1, borderColor: "rgba(96,165,250,0.18)", backgroundColor: "rgba(255,255,255,0.05)",
  },
  input: { flex: 1, color: "#fff", fontSize: 14, height: "100%" },
  filterBtn: {
    width: 48, height: 48, borderRadius: 15, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "rgba(96,165,250,0.25)", backgroundColor: "rgba(37,99,235,0.18)",
  },
  filterBtnActive: { backgroundColor: "#2563EB", borderColor: "#3B82F6" },
  badge: {
    position: "absolute", top: -5, right: -5, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 4,
    backgroundColor: "#F59E0B", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#0B1B4D",
  },
  badgeText: { color: "#0B1437", fontSize: 10, fontWeight: "900" },
});
