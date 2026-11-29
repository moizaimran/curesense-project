// Shared client-side date/time filtering for patient lists (Appointments, Scans).
// All calendar maths is in Pakistan time on plain YYYY-MM-DD strings.
import { prettyDate, todayPk } from "@/utils/calendar";

export type ListDateRange =
  | "" | "upcoming" | "today" | "last_7_days" | "this_month" | "previous_month" | "custom";
export type ListTimeSlot = "" | "morning" | "afternoon" | "evening" | "night";

export const TIME_SLOT_OPTIONS: { key: ListTimeSlot; label: string; hint: string; icon: string }[] = [
  { key: "morning", label: "Morning", hint: "6 AM – 12 PM", icon: "sunny-outline" },
  { key: "afternoon", label: "Afternoon", hint: "12 – 5 PM", icon: "partly-sunny-outline" },
  { key: "evening", label: "Evening", hint: "5 – 9 PM", icon: "cloudy-night-outline" },
  { key: "night", label: "Night", hint: "9 PM – 6 AM", icon: "moon-outline" },
];

export const DATE_LABELS: Record<Exclude<ListDateRange, "">, string> = {
  upcoming: "Upcoming",
  today: "Today",
  last_7_days: "Last 7 days",
  this_month: "This month",
  previous_month: "Last month",
  custom: "Pick dates",
};

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// ISO timestamp → { date: "YYYY-MM-DD", minutes } in Pakistan time
export function pkParts(iso: string) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// "14:30" → 870
export function hmToMinutes(hm: string) {
  const [h, m] = (hm || "").split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : NaN;
}

function addDays(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function matchesDate(ymd: string, range: ListDateRange, from: string, to: string, today = todayPk()) {
  if (!range) return true;
  if (!ymd) return false;
  switch (range) {
    case "upcoming": return ymd >= today;
    case "today": return ymd === today;
    case "last_7_days": return ymd >= addDays(today, -6) && ymd <= today;
    case "this_month": return ymd.slice(0, 7) === today.slice(0, 7);
    case "previous_month": {
      const prev = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
      return ymd.slice(0, 7) === prev;
    }
    case "custom":
      if (!from) return true;               // nothing picked yet
      return ymd >= from && ymd <= (to || from);
    default: return true;
  }
}

const SLOTS: Record<Exclude<ListTimeSlot, "">, [number, number]> = {
  morning: [360, 720], afternoon: [720, 1020], evening: [1020, 1260], night: [1260, 360],
};

export function matchesTime(minutes: number, slot: ListTimeSlot) {
  if (!slot) return true;
  if (!Number.isFinite(minutes)) return false;
  const [a, b] = SLOTS[slot];
  return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

export function dateChipLabel(range: ListDateRange, from: string, to: string) {
  if (!range) return "";
  if (range === "custom") {
    if (!from) return "";
    return !to || to === from ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`;
  }
  return DATE_LABELS[range];
}
