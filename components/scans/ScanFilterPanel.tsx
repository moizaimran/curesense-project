// Scan history filters: result, when (presets or calendar), time of day, order.
import DateRangeCalendar from "@/components/reports/DateRangeCalendar";
import { Group, PanelShell, Pill } from "@/components/filters/FilterBits";
import { todayPk } from "@/utils/calendar";
import { DATE_LABELS, TIME_SLOT_OPTIONS } from "@/utils/listFilters";
import { SCAN_DATE_RANGES, SCAN_RESULTS, ScanFilters } from "@/utils/scanFilters";

export default function ScanFilterPanel({
  filters,
  set,
  onReset,
}: {
  filters: ScanFilters;
  set: (patch: Partial<ScanFilters>) => void;
  onReset: () => void;
}) {
  return (
    <PanelShell onReset={onReset}>
      <Group icon="pulse-outline" title="Result">
        {SCAN_RESULTS.map((r) => (
          <Pill key={r.key} label={r.label} icon={r.icon} active={filters.result === r.key}
            onPress={() => set({ result: filters.result === r.key ? "" : r.key })} />
        ))}
      </Group>

      <Group
        icon="calendar-outline"
        title="Uploaded"
        below={filters.range === "custom" ? (
          <DateRangeCalendar
            from={filters.from}
            to={filters.to}
            today={todayPk()}
            onChange={({ from, to }) => set({ from, to })}
          />
        ) : null}
      >
        {SCAN_DATE_RANGES.map((k) => (
          <Pill key={k} label={DATE_LABELS[k]} icon={k === "custom" ? "calendar-number-outline" : undefined}
            active={filters.range === k}
            onPress={() => set(filters.range === k ? { range: "", from: "", to: "" } : { range: k, from: "", to: "" })} />
        ))}
      </Group>

      <Group icon="time-outline" title="Time of day">
        {TIME_SLOT_OPTIONS.map((t) => (
          <Pill key={t.key} label={t.label} hint={t.hint} icon={t.icon} active={filters.time_slot === t.key}
            onPress={() => set({ time_slot: filters.time_slot === t.key ? "" : t.key })} />
        ))}
      </Group>

      <Group icon="swap-vertical-outline" title="Show">
        <Pill label="Newest first" active={filters.sort === "newest"} onPress={() => set({ sort: "newest" })} />
        <Pill label="Oldest first" active={filters.sort === "oldest"} onPress={() => set({ sort: "oldest" })} />
      </Group>
    </PanelShell>
  );
}
