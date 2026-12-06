// Scan page filters (client-side — the patient's upload history is already loaded).
import {
  dateChipLabel,
  ListDateRange,
  ListTimeSlot,
  matchesDate,
  matchesTime,
  pkParts,
  TIME_SLOT_OPTIONS,
} from "@/utils/listFilters";

export type ScanType = "all" | "pdf" | "xray" | "ct_mri";
export type ScanResult = "" | "ready" | "analysing" | "attention" | "failed";

export interface ScanLike {
  upload_type: string;
  status: string;            // processing | complete | error | unavailable
  original_filename?: string;
  flagged_abnormal?: boolean;
  created_at: string;
}

export interface ScanFilters {
  type: ScanType;
  q: string;
  result: ScanResult;
  range: ListDateRange;
  from: string;
  to: string;
  time_slot: ListTimeSlot;
  sort: "newest" | "oldest";
}

export const DEFAULT_SCAN_FILTERS: ScanFilters = {
  type: "all", q: "", result: "", range: "", from: "", to: "", time_slot: "", sort: "newest",
};

export const SCAN_TABS: { key: ScanType; label: string; icon: string }[] = [
  { key: "all", label: "All", icon: "albums-outline" },
  { key: "pdf", label: "PDF / Report", icon: "document-text-outline" },
  { key: "xray", label: "X-ray", icon: "scan-outline" },
  { key: "ct_mri", label: "CT / MRI", icon: "body-outline" },
];

export const SCAN_RESULTS: { key: Exclude<ScanResult, "">; label: string; icon: string }[] = [
  { key: "ready", label: "Results ready", icon: "checkmark-circle-outline" },
  { key: "attention", label: "Needs attention", icon: "alert-circle-outline" },
  { key: "analysing", label: "Still analysing", icon: "hourglass-outline" },
  { key: "failed", label: "Couldn't analyse", icon: "close-circle-outline" },
];

export const SCAN_DATE_RANGES: Exclude<ListDateRange, "">[] =
  ["today", "last_7_days", "this_month", "previous_month", "custom"];

function resultMatches(item: ScanLike, r: ScanResult) {
  switch (r) {
    case "": return true;
    case "ready": return item.status === "complete";
    case "attention": return item.status === "complete" && !!item.flagged_abnormal;
    case "analysing": return item.status === "processing";
    case "failed": return item.status === "error" || item.status === "unavailable";
  }
}

// Everything except the type tab (so the tab counts reflect the other filters)
export function applyScanFilters<T extends ScanLike>(items: T[], f: ScanFilters, today?: string): T[] {
  const q = f.q.trim().toLowerCase();
  const out = items.filter((i) => {
    const at = pkParts(i.created_at);
    if (!matchesDate(at.date, f.range, f.from, f.to, today)) return false;
    if (!matchesTime(at.minutes, f.time_slot)) return false;
    if (!resultMatches(i, f.result)) return false;
    if (q && !(i.original_filename ?? "").toLowerCase().includes(q)) return false;
    return true;
  });
  out.sort((a, b) => {
    const d = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    return f.sort === "oldest" ? -d : d;
  });
  return out;
}

export function byType<T extends ScanLike>(items: T[], type: ScanType): T[] {
  return type === "all" ? items : items.filter((i) => i.upload_type === type);
}

export interface ScanChip {
  key: string;
  label: string;
  reset: Partial<ScanFilters>;
}

export function scanChips(f: ScanFilters): ScanChip[] {
  const chips: ScanChip[] = [];
  if (f.result) chips.push({ key: "result", label: SCAN_RESULTS.find((r) => r.key === f.result)!.label, reset: { result: "" } });
  const dl = dateChipLabel(f.range, f.from, f.to);
  if (dl) chips.push({ key: "range", label: dl, reset: { range: "", from: "", to: "" } });
  if (f.time_slot) chips.push({ key: "time_slot", label: TIME_SLOT_OPTIONS.find((t) => t.key === f.time_slot)!.label, reset: { time_slot: "" } });
  if (f.sort !== "newest") chips.push({ key: "sort", label: "Oldest first", reset: { sort: "newest" } });
  return chips;
}
