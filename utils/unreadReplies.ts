// How many appointments have a doctor reply the patient hasn't read yet.
// Shared by the Appointments tab badge, the Appointments list and the chat
// screen (which clears it after marking messages read).
import { useSyncExternalStore } from "react";

import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

let count = 0;
const listeners = new Set<() => void>();

function set(next: number) {
  if (next === count) return;
  count = next;
  listeners.forEach((l) => l());
}

export function setUnreadFromList(appointments: { has_unread_doctor_reply?: boolean }[]) {
  set(appointments.filter((a) => a.has_unread_doctor_reply).length);
}

// Re-count from the server. Silent on failure — the badge just keeps its value.
export async function refreshUnreadReplies(): Promise<void> {
  try {
    const [token, patientId] = await Promise.all([Storage.getAuthToken(), Storage.getItemAsync("patient_id")]);
    if (!token || !patientId) return;
    const res = await fetch(`${API_URL}/api/patients/${patientId}/appointments`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data)) setUnreadFromList(data);
  } catch {
    // offline — try again on the next event
  }
}

export function resetUnreadReplies() {
  set(0);
}

export function useUnreadReplies(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count,
  );
}
