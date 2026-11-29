// Collapsible filters for the Health Reports page — plain, patient-friendly
// choices: when (presets or a calendar), time of day, who they were referred
// to, appointment, and order.
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { Group, Pill } from "@/components/filters/FilterBits";

import DateRangeCalendar from "@/components/reports/DateRangeCalendar";
import { todayPk } from "@/utils/calendar";
import { APPOINTMENT_FILTERS, DATE_RANGES, NOT_REFERRED, ReportFilters, SORTS, TIME_SLOTS } from "@/utils/reportFilters";

type SetFilters = (patch: Partial<ReportFilters>) => void;

export default function FilterPanel({
  filters,
  set,
  onReset,
  referredOptions = [],
}: {
  filters: ReportFilters;
  set: SetFilters;
  onReset: () => void;
  referredOptions?: string[];   // specialists from this patient's own reports
}) {
  const toggleReferred = (v: string) => set({ referred_to: filters.referred_to === v ? "" : v });
  return (
    <View style={s.panel}>
      <Group
        icon="calendar-outline"
        title="When"
        below={filters.range === "custom" ? (
          <DateRangeCalendar
            from={filters.from}
            to={filters.to}
            today={todayPk()}
            onChange={({ from, to }) => set({ from, to })}
          />
        ) : null}
      >
        {DATE_RANGES.map((d) => (
          <Pill key={d.key} label={d.label} icon={d.key === "custom" ? "calendar-number-outline" : undefined}
            active={filters.range === d.key}
            onPress={() => set(filters.range === d.key ? { range: "", from: "", to: "" } : { range: d.key, from: "", to: "" })} />
        ))}
      </Group>

      <Group icon="time-outline" title="Time of day">
        {TIME_SLOTS.map((t) => (
          <Pill key={t.key} label={t.label} hint={t.hint} icon={t.icon} active={filters.time_slot === t.key}
            onPress={() => set({ time_slot: filters.time_slot === t.key ? "" : t.key })} />
        ))}
      </Group>

      {referredOptions.length > 0 && (
        <Group icon="person-outline" title="Referred to">
          {referredOptions.map((sp) => (
            <Pill key={sp} label={sp} active={filters.referred_to === sp} onPress={() => toggleReferred(sp)} />
          ))}
          <Pill label="Not referred" active={filters.referred_to === NOT_REFERRED} onPress={() => toggleReferred(NOT_REFERRED)} />
        </Group>
      )}

      <Group icon="medkit-outline" title="Appointment">
        {APPOINTMENT_FILTERS.map((a) => (
          <Pill key={a.key} label={a.label} active={filters.appointment === a.key}
            onPress={() => set({ appointment: filters.appointment === a.key ? "" : a.key })} />
        ))}
      </Group>

      <Group icon="swap-vertical-outline" title="Show">
        {SORTS.map((x) => (
          <Pill key={x.key} label={x.label} active={filters.sort === x.key} onPress={() => set({ sort: x.key })} />
        ))}
      </Group>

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
