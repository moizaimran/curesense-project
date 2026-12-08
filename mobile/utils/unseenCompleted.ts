// How many completed appointments the patient hasn't opened yet.
// Shared by the Appointments tab badge, the "Completed" filter tab, and
// individual appointment cards. Cleared when the patient opens the detail
// screen of a completed appointment.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "cs:seenCompletedIds";

let count = 0;
const listeners = new Set<() => void>();

// IDs the patient has opened — persisted to AsyncStorage so they survive app reloads.
const localSeenIds = new Set<string>();

// Load persisted seen IDs from storage at startup before any count is derived.
const initPromise = AsyncStorage.getItem(STORAGE_KEY).then((json) => {
  if (!json) return;
  try {
    (JSON.parse(json) as string[]).forEach((id) => localSeenIds.add(id));
  } catch {
    // ignore corrupted entry
  }
});

function set(next: number) {
  if (next === count) return;
  count = next;
  listeners.forEach((l) => l());
}

function persistSeenIds() {
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([...localSeenIds])).catch(() => {});
}

// Wait for the async init so that previously-seen IDs are loaded before counting.
export async function setUnseenFromList(
  appointments: { _id: string; status: string; patient_seen_completed_at?: string | null }[],
) {
  await initPromise;
  set(
    appointments.filter(
      (a) =>
        a.status === "completed" &&
        !a.patient_seen_completed_at &&
        !localSeenIds.has(a._id),
    ).length,
  );
}

// Call when the patient opens a completed appointment detail screen.
// Registers the ID locally and persists it so the count stays correct across reloads.
export function markLocalSeen(id: string) {
  if (localSeenIds.has(id)) return;
  localSeenIds.add(id);
  persistSeenIds();
  set(Math.max(0, count - 1));
}

// Returns true if the appointment still has an unseen "completed" state,
// taking into account both the server field and anything marked locally.
export function isUnseenCompleted(id: string, serverSeenAt?: string | null): boolean {
  return !serverSeenAt && !localSeenIds.has(id);
}

export function resetUnseenCompleted() {
  localSeenIds.clear();
  AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  set(0);
}

export function useUnseenCompleted(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count,
  );
}
