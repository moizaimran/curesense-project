// Health Reports filters — kept deliberately simple for patients:
// status, when (presets or dates picked on a calendar), time of day, who they
// were referred to, whether an appointment was booked, and newest/oldest.
// Backend: GET /api/sessions/patient/:id/history (reportHistoryService).

export type StatusTab = "all" | "completed" | "in_progress" | "ended";
import { prettyDate } from "@/utils/calendar";

export type DateRange = "" | "today" | "last_7_days" | "this_month" | "previous_month" | "custom";
export type TimeSlot = "" | "morning" | "afternoon" | "evening" | "night";
export type AppointmentFilter = "" | "has" | "not_booked" | "cancelled";
export type SortKey = "newest" | "oldest";

export const NOT_REFERRED = "__not_referred__";

export interface ReportFilters {
  status: StatusTab;
  q: string;
  range: DateRange;
  from: string;                 // YYYY-MM-DD, only for range "custom"
  to: string;
  time_slot: TimeSlot;
  referred_to: string;          // "" | a specialist (e.g. "Cardiologist") | NOT_REFERRED
  appointment: AppointmentFilter;
  sort: SortKey;
}

export const DEFAULT_FILTERS: ReportFilters = {
  status: "all", q: "", range: "", from: "", to: "", time_slot: "", referred_to: "", appointment: "", sort: "newest",
};

export const STATUS_TABS: { key: StatusTab; label: string; icon: string }[] = [
  { key: "all", label: "All", icon: "albums-outline" },
  { key: "completed", label: "Completed", icon: "checkmark-circle-outline" },
  { key: "in_progress", label: "In Progress", icon: "time-outline" },
  { key: "ended", label: "Expired", icon: "close-circle-outline" },
];

export const DATE_RANGES: { key: DateRange; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "last_7_days", label: "Last 7 days" },
  { key: "this_month", label: "This month" },
  { key: "previous_month", label: "Last month" },
  { key: "custom", label: "Pick dates" },
];

// Time the consultation was started (Pakistan time)
export const TIME_SLOTS: { key: TimeSlot; label: string; hint: string; icon: string }[] = [
  { key: "morning", label: "Morning", hint: "6 AM – 12 PM", icon: "sunny-outline" },
  { key: "afternoon", label: "Afternoon", hint: "12 – 5 PM", icon: "partly-sunny-outline" },
  { key: "evening", label: "Evening", hint: "5 – 9 PM", icon: "cloudy-night-outline" },
  { key: "night", label: "Night", hint: "9 PM – 6 AM", icon: "moon-outline" },
];

export const APPOINTMENT_FILTERS: { key: AppointmentFilter; label: string }[] = [
  { key: "has", label: "Appointment booked" },
  { key: "not_booked", label: "No appointment" },
  { key: "cancelled", label: "Appointment cancelled" },
];

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
];

// Query string for the API (only non-default values)
export function buildQuery(f: ReportFilters, page = 1, limit = 50): string {
  const p = new URLSearchParams({ page: String(page), limit: String(limit), sort: f.sort });
  if (f.status !== "all") p.set("status", f.status);
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.range === "custom") {
    // only once a day is picked; a single day = from and to the same
    if (f.from) {
      p.set("range", "custom");
      p.set("from", f.from);
      p.set("to", f.to || f.from);
    }
  } else if (f.range) {
    p.set("range", f.range);
  }
  if (f.time_slot) p.set("time_slot", f.time_slot);
  if (f.referred_to === NOT_REFERRED) p.set("referral", "not_referred");
  else if (f.referred_to) p.set("specialty", f.referred_to);
  if (f.appointment) p.set("appointment", f.appointment);
  return p.toString();
}

export interface Chip {
  key: string;
  label: string;
  reset: Partial<ReportFilters>;
}

// Removable chips for the panel filters (status tab and search are visible on their own)
export function activeChips(f: ReportFilters): Chip[] {
  const chips: Chip[] = [];
  if (f.range === "custom") {
    if (f.from) {
      const label = !f.to || f.to === f.from ? prettyDate(f.from) : `${prettyDate(f.from)} – ${prettyDate(f.to)}`;
      chips.push({ key: "range", label, reset: { range: "", from: "", to: "" } });
    }
  } else if (f.range) {
    chips.push({ key: "range", label: DATE_RANGES.find((d) => d.key === f.range)!.label, reset: { range: "" } });
  }
  if (f.time_slot) {
    chips.push({ key: "time_slot", label: TIME_SLOTS.find((t) => t.key === f.time_slot)!.label, reset: { time_slot: "" } });
  }
  if (f.referred_to) {
    chips.push({
      key: "referred_to",
      label: f.referred_to === NOT_REFERRED ? "Not referred" : `Referred to ${f.referred_to}`,
      reset: { referred_to: "" },
    });
  }
  if (f.appointment) chips.push({ key: "appointment", label: APPOINTMENT_FILTERS.find((a) => a.key === f.appointment)!.label, reset: { appointment: "" } });
  if (f.sort !== "newest") chips.push({ key: "sort", label: SORTS.find((s) => s.key === f.sort)!.label, reset: { sort: "newest" } });
  return chips;
}

export function hasAnyFilter(f: ReportFilters): boolean {
  return f.status !== "all" || !!f.q.trim() || activeChips(f).length > 0;
}
