// Appointments page filters (client-side — a patient's appointment list is small
// and already fully loaded). The status tabs stay on the screen; everything here
// narrows within them.
import {
  dateChipLabel,
  hmToMinutes,
  ListDateRange,
  ListTimeSlot,
  matchesDate,
  matchesTime,
  TIME_SLOT_OPTIONS,
} from "@/utils/listFilters";

export interface AppointmentLike {
  status: string;
  requested_slot: { date: string; start_time: string; end_time: string } | null;
  doctor_id: { specialty?: string; hospital_clinic?: string; user_id?: { name?: string } | null } | null;
  has_unread_patient_query?: boolean;
}

export interface ApptFilters {
  q: string;
  range: ListDateRange;
  from: string;
  to: string;
  time_slot: ListTimeSlot;
  specialty: string;
  sort: "newest" | "oldest";
}

export const DEFAULT_APPT_FILTERS: ApptFilters = {
  q: "", range: "", from: "", to: "", time_slot: "", specialty: "", sort: "newest",
};

export const APPT_DATE_RANGES: Exclude<ListDateRange, "">[] =
  ["upcoming", "today", "last_7_days", "this_month", "previous_month", "custom"];

export function applyAppointmentFilters<T extends AppointmentLike>(list: T[], f: ApptFilters, today?: string): T[] {
  const q = f.q.trim().toLowerCase();
  const out = list.filter((a) => {
    const slot = a.requested_slot;
    if (!matchesDate(slot?.date?.slice(0, 10) ?? "", f.range, f.from, f.to, today)) return false;
    if (!matchesTime(hmToMinutes(slot?.start_time ?? ""), f.time_slot)) return false;
    if (f.specialty && (a.doctor_id?.specialty ?? "").toLowerCase() !== f.specialty.toLowerCase()) return false;
    if (q) {
      const hay = [a.doctor_id?.user_id?.name, a.doctor_id?.specialty, a.doctor_id?.hospital_clinic]
        .filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const key = (a: T) => `${a.requested_slot?.date ?? ""} ${a.requested_slot?.start_time ?? ""}`;
  out.sort((a, b) => (f.sort === "oldest" ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a))));
  // unread replies stay on top, as before
  out.sort((a, b) => (b.has_unread_patient_query ? 1 : 0) - (a.has_unread_patient_query ? 1 : 0));
  return out;
}

export interface ApptChip {
  key: string;
  label: string;
  reset: Partial<ApptFilters>;
}

export function appointmentChips(f: ApptFilters): ApptChip[] {
  const chips: ApptChip[] = [];
  const dl = dateChipLabel(f.range, f.from, f.to);
  if (dl) chips.push({ key: "range", label: dl, reset: { range: "", from: "", to: "" } });
  if (f.time_slot) chips.push({ key: "time_slot", label: TIME_SLOT_OPTIONS.find((t) => t.key === f.time_slot)!.label, reset: { time_slot: "" } });
  if (f.specialty) chips.push({ key: "specialty", label: f.specialty, reset: { specialty: "" } });
  if (f.sort !== "newest") chips.push({ key: "sort", label: "Oldest first", reset: { sort: "newest" } });
  return chips;
}

export function specialtiesIn(list: AppointmentLike[]): string[] {
  return [...new Set(list.map((a) => a.doctor_id?.specialty).filter(Boolean) as string[])].sort();
}
