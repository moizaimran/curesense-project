import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

// Empty state when filters match nothing (the "no reports at all" state lives in the screen).
export default function NoResults({ onReset }: { onReset: () => void }) {
  return (
    <View style={s.box} accessibilityRole="summary">
      <View style={s.iconOuter}>
        <Ionicons name="funnel-outline" size={30} color="#60A5FA" />
      </View>
      <Text style={s.title}>No reports match these filters</Text>
      <Text style={s.sub}>Try a wider date range, another status, or remove a filter.</Text>
      <TouchableOpacity style={s.btn} onPress={onReset} activeOpacity={0.85} accessibilityRole="button">
        <Ionicons name="refresh-outline" size={16} color="#fff" />
        <Text style={s.btnText}>Reset filters</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    alignItems: "center", paddingVertical: 34, paddingHorizontal: 22, marginTop: 18, borderRadius: 22,
    borderWidth: 1, borderColor: "rgba(96,165,250,0.14)", backgroundColor: "rgba(255,255,255,0.035)",
  },
  iconOuter: {
    width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center", marginBottom: 14,
    backgroundColor: "rgba(37,99,235,0.12)", borderWidth: 1, borderColor: "rgba(96,165,250,0.22)",
  },
  title: { color: "#fff", fontSize: 17, fontWeight: "800", textAlign: "center" },
  sub: { color: "rgba(255,255,255,0.5)", fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 6, maxWidth: 300 },
  btn: {
    flexDirection: "row", alignItems: "center", gap: 7, marginTop: 18, paddingVertical: 11, paddingHorizontal: 18,
    borderRadius: 13, backgroundColor: "#2563EB",
  },
  btnText: { color: "#fff", fontWeight: "800", fontSize: 14 },
});
