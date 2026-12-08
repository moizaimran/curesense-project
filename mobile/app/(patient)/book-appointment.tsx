import * as Storage from "@/utils/storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Ionicons } from "@expo/vector-icons";
import { Button, Notice, ScreenHeader } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, type as t } from "@/constants/theme";
import { formatPKR } from "@/utils/payment";

// ── Types ──────────────────────────────────────────────────────────────────────

// A day the doctor is online. Patients book the whole window; when the doctor
// set a daily limit, spots_left says how many places remain.
interface AvailableDate {
  date: string; // "YYYY-MM-DD"
  start_time: string | null;
  end_time: string | null;
  max_patients?: number | null;
  spots_left?: number | null;
  full: boolean;
}

const hasLimit = (d: AvailableDate) => typeof d.spots_left === "number";

// ── Helpers ────────────────────────────────────────────────────────────────────

// Format "YYYY-MM-DD" into a friendly "Sat, 20 Sep" label without any Date()
// timezone conversion — parse the string parts directly.
function formatDateLabel(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  const d = new Date(year, month - 1, day); // local, no UTC shift
  const weekday = d.toLocaleDateString("en-GB", { weekday: "short" });
  const monthName = d.toLocaleDateString("en-GB", { month: "short" });
  return { weekday, day, monthName };
}

function formatFullDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  const d = new Date(year, month - 1, day);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// ── Date button ────────────────────────────────────────────────────────────────

function DateButton({
  item,
  selected,
  onPress,
}: {
  item: AvailableDate;
  selected: boolean;
  onPress: () => void;
}) {
  const { weekday, day, monthName } = formatDateLabel(item.date);
  const disabled = item.full;
  const fg = selected ? color.onPrimary : disabled ? color.disabled : color.ink;

  return (
    <Pressable
      style={[dateBtn.card, selected && dateBtn.cardSelected, disabled && dateBtn.cardDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={`${formatFullDate(item.date)}${disabled ? ", fully booked" : hasLimit(item) ? `, ${item.spots_left} places left` : ""}`}
    >
      <Text style={[t.label, { color: selected ? color.onPrimary : disabled ? color.disabled : color.muted }]}>{weekday}</Text>
      <Text style={[dateBtn.day, { color: fg }]}>{day}</Text>
      <Text style={[t.label, { color: selected ? color.onPrimary : disabled ? color.disabled : color.muted }]}>{monthName}</Text>
      {disabled ? (
        <Text style={[t.caption, { color: color.dangerText }]}>Full</Text>
      ) : hasLimit(item) ? (
        <Text style={[t.caption, { color: selected ? color.onPrimary : color.successText }]}>{item.spots_left} left</Text>
      ) : null}
    </Pressable>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function BookAppointmentScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { doctor_profile_id, doctor_name, specialty, report_id, session_id } =
    useLocalSearchParams<{
      doctor_profile_id: string;
      doctor_name: string;
      specialty: string;
      report_id: string;
      session_id: string;
    }>();

  const [availableDates, setAvailableDates] = useState<AvailableDate[]>([]);
  const [datesLoading, setDatesLoading] = useState(true);
  const [datesError, setDatesError] = useState("");

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // The chosen day's online hours: that whole window is what gets booked
  const selectedDay = availableDates.find((d) => d.date === selectedDate) ?? null;
  const selectedSlot =
    selectedDay?.start_time && selectedDay?.end_time
      ? { start_time: selectedDay.start_time, end_time: selectedDay.end_time }
      : null;

  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState("");
  // Consultation fee (PKR) — shown before booking; null while loading
  const [fee, setFee] = useState<number | null>(null);
  // Set after a free booking is confirmed; shows success panel instead of redirecting
  const [booked, setBooked] = useState<{ appointment_id: string } | null>(null);

  useEffect(() => {
    if (!doctor_profile_id) return;
    Storage.getAuthToken().then((token) =>
      fetch(`${API_URL}/api/doctors/${doctor_profile_id}`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => r.json())
        .then((d) => setFee(Number(d.consultation_fee) || 0))
        .catch(() => setFee(0)),
    );
  }, [doctor_profile_id]);

  // ── Load the doctor's available dates (buttons) ──────────────────────────────
  useEffect(() => {
    if (!doctor_profile_id) return;
    loadAvailableDates();
  }, [doctor_profile_id]);

  async function loadAvailableDates() {
    setDatesLoading(true);
    setDatesError("");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(
        `${API_URL}/api/doctors/${doctor_profile_id}/availability/dates`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const data = await res.json();
      const dates: AvailableDate[] = data.dates ?? [];
      setAvailableDates(dates);
      if (dates.length === 0) {
        setDatesError("This doctor has no available dates right now.");
      }
    } catch {
      setDatesError("Could not load available dates.");
    } finally {
      setDatesLoading(false);
    }
  }

  // ── Confirm booking ───────────────────────────────────────────────────────────
  async function confirmBooking() {
    if (!selectedDate || !selectedSlot) return;
    if (!report_id) {
      setBookingError("Please select a report to share with the doctor before booking.");
      return;
    }
    setBooking(true);
    setBookingError("");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/appointments`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          doctor_profile_id,
          report_id,
          slot: {
            date: selectedDate,
            start_time: selectedSlot.start_time,
            end_time: selectedSlot.end_time,
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Booking failed");

      // Paid: slot is held — go straight to checkout with no delay.
      // Free: show a success panel with "View appointment" and "Back to Reports" options.
      if (data.payment_required) {
        router.replace({
          pathname: "/(patient)/payment",
          params: { appointment_id: data.appointment._id, doctor_name: doctor_name ?? "" },
        } as any);
      } else {
        setBooked({ appointment_id: data.appointment._id });
      }
    } catch (e: any) {
      // If the day filled up right as we tried to book, refresh both the
      // date list and the slots for this date so the patient sees it.
      if (e.message?.toLowerCase().includes("fully booked")) {
        loadAvailableDates();
        setSelectedDate(null);
      }
      setBookingError(e.message ?? "Booking failed. Please try again.");
    } finally {
      setBooking(false);
    }
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={s.column}>
        <ScreenHeader
          title="Book appointment"
          subtitle={[doctor_name ? `Dr. ${doctor_name}` : "", specialty].filter(Boolean).join(", ")}
          onBack={() => router.back()}
        />
      </View>

      <ScrollView contentContainerStyle={[s.container, { paddingBottom: insets.bottom + space.xxl }]} showsVerticalScrollIndicator={false}>
        {/* ── Booking confirmed (free consultations) ─────────────────────────── */}
        {booked ? (
          <View style={s.successBox}>
            <View style={s.successIcon}>
              <Ionicons name="checkmark-circle" size={48} color={color.success} />
            </View>
            <Text style={[s.step, { textAlign: "center" }]}>Appointment requested</Text>
            <Text style={[t.body, { color: color.inkSoft, textAlign: "center" }]}>
              An admin reviews your request before the doctor is notified. You'll see the status in Appointments.
            </Text>
            <Button
              icon="calendar-outline"
              label="View appointment"
              onPress={() =>
                router.replace({
                  pathname: "/(patient)/appointment-detail",
                  params: { appointment_id: booked.appointment_id, doctor_name: doctor_name ?? "" },
                } as any)
              }
            />
            <Button
              variant="secondary"
              icon="document-text-outline"
              label="Back to Reports"
              onPress={() => router.replace("/(patient)/(tabs)/reports" as any)}
            />
          </View>
        ) : (
          <>
        {/* Step 1: date */}
        <View style={s.section}>
          <Text style={s.step} accessibilityRole="header">1. Choose a day</Text>
          {datesLoading ? (
            <ActivityIndicator color={color.primary} style={{ marginVertical: 20 }} accessibilityLabel="Loading available days" />
          ) : datesError && availableDates.length === 0 ? (
            <Notice tone="danger">{datesError}</Notice>
          ) : availableDates.length === 0 ? (
            <Text style={[t.body, { color: color.muted }]}>This doctor has no open days right now. Try another doctor or check back later.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: space.sm, paddingRight: layout.gutter }}
              style={{ marginRight: -layout.gutter }}
              accessibilityRole="radiogroup"
            >
              {availableDates.map((item) => (
                <DateButton
                  key={item.date}
                  item={item}
                  selected={selectedDate === item.date}
                  onPress={() => { setSelectedDate(item.date); setBookingError(""); }}
                />
              ))}
            </ScrollView>
          )}
          {/* After "fully booked" the selection is cleared (step 3 hides), so show why here */}
          {!selectedDate && bookingError ? <Notice tone="danger">{bookingError}</Notice> : null}
        </View>

        {/* Step 2: the doctor's online hours that day */}
        {selectedDay && (
          <View style={s.section}>
            <Text style={s.step} accessibilityRole="header">2. Doctor's online hours</Text>
            {selectedSlot ? (
              <View style={s.hours} accessible accessibilityLabel={`${formatFullDate(selectedDay.date)}, online from ${selectedSlot.start_time} to ${selectedSlot.end_time}${hasLimit(selectedDay) ? `, ${selectedDay.spots_left} places left` : ""}`}>
                <Text style={[t.caption, { color: color.muted }]}>{formatFullDate(selectedDay.date)}</Text>
                <Text style={s.hoursTime}>{selectedSlot.start_time} to {selectedSlot.end_time}</Text>
                <Text style={[t.body, { color: color.inkSoft }]}>
                  Your appointment is during these hours, when the doctor is online.
                  {hasLimit(selectedDay) ? ` ${selectedDay.spots_left} places left.` : ""}
                </Text>
              </View>
            ) : (
              <Notice tone="danger">The doctor hasn't set hours for this day. Choose another day.</Notice>
            )}
          </View>
        )}

        {/* Step 3: confirm */}
        {selectedDate && selectedSlot && (
          <View style={s.section}>
            <Text style={s.step} accessibilityRole="header">3. Check and confirm</Text>
            <View style={s.summary}>
              <SummaryRow label="Doctor" value={`Dr. ${doctor_name}`} />
              <SummaryRow label="Specialty" value={specialty || "Not given"} />
              <SummaryRow label="Date" value={formatFullDate(selectedDate)} />
              <SummaryRow label="Online hours" value={`${selectedSlot.start_time} to ${selectedSlot.end_time}`} />
              <SummaryRow label="Shared with doctor" value={report_id ? "Your consultation report" : "Nothing"} />
              <SummaryRow
                label="Fee"
                value={fee === null ? "Loading…" : fee > 0 ? `${formatPKR(fee)}, paid before the visit` : "Free"}
                last
              />
            </View>

            {bookingError ? <Notice tone="danger">{bookingError}</Notice> : null}

            <Button
              icon={fee && fee > 0 ? "card-outline" : "checkmark-circle-outline"}
              label={fee && fee > 0 ? `Continue to payment, ${formatPKR(fee)}` : "Request appointment"}
              onPress={confirmBooking}
              loading={booking}
              style={{ minHeight: 54 }}
            />

            <Text style={t.caption}>
              {fee && fee > 0
                ? "We hold your place while you pay. An admin then checks the payment and confirms your appointment. If it isn't approved, the fee is refunded."
                : "An admin reviews your request before the doctor is told about it."}
            </Text>
          </View>
        )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function SummaryRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.summaryRow, !last && s.summaryDivider]}>
      <Text style={[t.body, { color: color.muted }]}>{label}</Text>
      <Text style={[t.bodyStrong, { flex: 1, textAlign: "right" }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  container: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter, gap: space.xl },
  section: { gap: space.md },
  step: { ...t.heading, color: color.navy },
  successBox: {
    gap: space.lg,
    padding: space.xl,
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: "center",
  },
  successIcon: { marginBottom: space.xs },
  summary: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: space.lg, minHeight: 52, paddingVertical: space.sm },
  summaryDivider: { borderBottomWidth: 1, borderBottomColor: color.line },
  hours: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.xs,
  },
  hoursTime: { fontFamily: font.bold, fontSize: 24, lineHeight: 30, color: color.navy },
});

const dateBtn = StyleSheet.create({
  card: {
    width: 76,
    minHeight: 104,
    paddingVertical: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  cardSelected: { backgroundColor: color.navy, borderColor: color.navy },
  cardDisabled: { backgroundColor: color.surfaceAlt, borderColor: color.line },
  day: { fontFamily: font.bold, fontSize: 24, lineHeight: 30 },
});
