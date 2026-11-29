// Appointments filters: when (incl. upcoming / calendar), time of day,
// doctor specialty (only if more than one), and order.
import DateRangeCalendar from "@/components/reports/DateRangeCalendar";
import { Group, PanelShell, Pill } from "@/components/filters/FilterBits";
import { APPT_DATE_RANGES, ApptFilters } from "@/utils/appointmentFilters";
import { todayPk } from "@/utils/calendar";
import { DATE_LABELS, TIME_SLOT_OPTIONS } from "@/utils/listFilters";

export default function AppointmentFilterPanel({
  filters,
  set,
  onReset,
  specialties,
}: {
  filters: ApptFilters;
  set: (patch: Partial<ApptFilters>) => void;
  onReset: () => void;
  specialties: string[];
}) {
  return (
    <PanelShell onReset={onReset}>
      <Group
        icon="calendar-outline"
        title="Appointment date"
        below={filters.range === "custom" ? (
          <DateRangeCalendar
            from={filters.from}
            to={filters.to}
            today={todayPk()}
            allowFuture
            onChange={({ from, to }) => set({ from, to })}
          />
        ) : null}
      >
        {APPT_DATE_RANGES.map((k) => (
          <Pill key={k} label={DATE_LABELS[k]} icon={k === "custom" ? "calendar-number-outline" : k === "upcoming" ? "arrow-forward-circle-outline" : undefined}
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

      {specialties.length > 1 && (
        <Group icon="person-outline" title="Doctor">
          {specialties.map((sp) => (
            <Pill key={sp} label={sp} active={filters.specialty === sp}
              onPress={() => set({ specialty: filters.specialty === sp ? "" : sp })} />
          ))}
        </Group>
      )}

      <Group icon="swap-vertical-outline" title="Show">
        <Pill label="Newest first" active={filters.sort === "newest"} onPress={() => set({ sort: "newest" })} />
        <Pill label="Oldest first" active={filters.sort === "oldest"} onPress={() => set({ sort: "oldest" })} />
      </Group>
    </PanelShell>
  );
}
