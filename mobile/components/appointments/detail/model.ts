// Types and helpers for the appointment screen (app/(patient)/appointment-detail.tsx).
import { Alert, Platform } from "react-native";

import { type ChatAttachmentMessage } from "@/components/ChatAttachment";
import { status as statusMeta } from "@/constants/theme";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface QueryMessage extends ChatAttachmentMessage {
  _id: string;
  sender: "patient" | "doctor";
  message: string;
  created_at: string;
  read: boolean;
}

// Adds or replaces a message by _id (live events can arrive more than once)
export function upsertMessage(list: QueryMessage[], msg: QueryMessage): QueryMessage[] {
  if (!msg?._id) return list;
  const i = list.findIndex((m) => m._id === msg._id);
  if (i === -1) return [...list, msg];
  const next = [...list];
  next[i] = { ...next[i], ...msg };
  return next;
}

export interface DoctorProfile {
  _id: string;
  specialty: string;
  hospital_clinic: string;
  location?: { city?: string };
  profile_photo_url?: string;
  user_id?: { name: string };
}

export interface TestUpload {
  _id: string;
  test_name: string;
  file_url: string;
  file_type: string;
  original_filename: string;
  uploaded_at: string;
}

export interface Appointment {
  _id: string;
  status: string;
  has_unread_patient_query: boolean;
  has_new_test_upload: boolean;

  requested_slot: {
    date: string;
    start_time: string;
    end_time: string;
  } | null;

  doctor_id: DoctorProfile | null;

  feedback: {
    notes?: string;
    recommendation?: string;
    tests_requested?: string[];
    submitted_at?: string;
  } | null;

  test_uploads: TestUpload[];
  queries: QueryMessage[];

  report_id: { _id: string } | string | null;
  session_name?: string | null;

  payment?: {
    required: boolean;
    amount: number;
    status: string;
    method: "card" | null;
    card_brand?: string;
    card_last4?: string;
  };

  patient_seen_completed_at?: string | null;
}

// ── Helpers ────────────────────────────────────────────────────────────────────

export function fmtDate(iso: string) {
  if (!iso) return "—";

  // Calendar dates are stored as YYYY-MM-DD.
  // Construct using local components so no timezone conversion can change
  // the displayed appointment date.
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);

  if (match) {
    const [, year, month, day] = match;

    return new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
    ).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function fmtTime(iso: string) {
  if (!iso) return "";

  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function confirmAsync(title: string, message: string): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }

  return new Promise((resolve) => {
    Alert.alert(title, message, [
      {
        text: "Keep it",
        style: "cancel",
        onPress: () => resolve(false),
      },
      {
        text: "Cancel Appointment",
        style: "destructive",
        onPress: () => resolve(true),
      },
    ]);
  });
}

export function alertError(message: string) {
  if (Platform.OS === "web") {
    window.alert(message);
  } else {
    Alert.alert("Error", message);
  }
}

// ── Status metadata ────────────────────────────────────────────────────────────

export const STATUS_META: Record<string, { label: string; color: string; bg: string; border: string }> = Object.fromEntries(
  Object.entries(statusMeta).map(([k, v]) => [k, { label: v.label, color: v.fg, bg: v.bg, border: v.bg }]),
);

// ── Chat pieces ────────────────────────────────────────────────────────────────

export function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return "Today";
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function doctorDisplayName(name?: string) {
  if (!name) return "Your doctor";
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
}
