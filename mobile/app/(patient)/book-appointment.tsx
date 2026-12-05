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

import { Button, Notice, ScreenHeader } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, type as t } from "@/constants/theme";
import { formatPKR } from "@/utils/payment";

// ── Types ──────────────────────────────────────────────────────────────────────

interface TimeSlot {
  start_time: string;
  end_time: string;
}

interface AvailableDate {
  date: string; // "YYYY-MM-DD"
  capacity_mode: boolean;
  start_time: string | null;
  end_time: string | null;
  max_patients?: number;
  spots_left?: number;
  full: boolean;
}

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
      accessibilityLabel={`${formatFullDate(item.date)}${disabled ? ", fully booked" : item.capacity_mode ? `, ${item.spots_left} places left` : ""}`}
    >
      <Text style={[t.label, { color: selected ? color.onPrimary : disabled ? color.disabled : color.muted }]}>{weekday}</Text>
      <Text style={[dateBtn.day, { color: fg }]}>{day}</Text>
      <Text style={[t.label, { color: selected ? color.onPrimary : disabled ? color.disabled : color.muted }]}>{monthName}</Text>
      {disabled ? (
        <Text style={[t.caption, { color: color.dangerText }]}>Full</Text>
      ) : item.capacity_mode ? (
        <Text style={[t.caption, { color: selected ? color.onPrimary : color.successText }]}>{item.spots_left} left</Text>
      ) : null}
    </Pressable>
  );
}

// ── Time slot pill ─────────────────────────────────────────────────────────────

function SlotPill({
  slot,
  selected,
  capacityMode,
  spotsLeft,
  onPress,
}: {
  slot: TimeSlot;
  selected: boolean;
  capacityMode?: boolean;
  spotsLeft?: number;
  onPress: () => void;
}) {
  const label = capacityMode ? `${slot.start_time} to ${slot.end_time}` : slot.start_time;
  return (
    <Pressable
      style={[slotS.pill, capacityMode && { flexBasis: "100%" }, selected && slotS.pillSelected]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={capacityMode && typeof spotsLeft === "number" ? `${label}, ${spotsLeft} places left` : label}
    >
      <Text style={[t.bodyStrong, { color: selected ? color.onPrimary : color.ink }]}>{label}</Text>
      {capacityMode && typeof spotsLeft === "number" && (
        <Text style={[t.caption, { color: selected ? color.onPrimary : color.muted }]}>{spotsLeft} places left</Text>
      )}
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
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState("");
  const [slotsCapacityMode, setSlotsCapacityMode] = useState(false);
  const [slotsSpotsLeft, setSlotsSpotsLeft] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);

  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState("");
  // Consultation fee (PKR) — shown before booking; null while loading
  const [fee, setFee] = useState<number | null>(null);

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

  // ── Load slots when a date button is tapped ──────────────────────────────────
  useEffect(() => {
    if (!selectedDate || !doctor_profile_id) return;
    setSlotsLoading(true);
    setSlotsError("");
    setSelectedSlot(null);
    setSlots([]);
    setSlotsCapacityMode(false);
    setSlotsSpotsLeft(null);

    Storage.getAuthToken().then((token) => {
      fetch(
        `${API_URL}/api/doctors/${doctor_profile_id}/availability?date=${selectedDate}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
        .then((r) => r.json())
        .then((data) => {
          setSlots(data.slots ?? []);
          setSlotsCapacityMode(Boolean(data.capacity_mode));
          setSlotsSpotsLeft(
            typeof data.spots_left === "number" ? data.spots_left : null,
          );

          if ((data.slots ?? []).length === 0) {
            setSlotsError(
              data.full
                ? "This day just filled up — please pick another date."
                : data.reason || "No available slots for this day.",
            );

            // If it just became full, refresh the date list so this
            // button shows as "Full" and the patient can pick elsewhere.
            if (data.full) {
              loadAvailableDates();
            }
          }
        })
        .catch(() => setSlotsError("Could not load available slots."))
        .finally(() => setSlotsLoading(false));
    });
  }, [selectedDate, doctor_profile_id]);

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

      // Paid consultation → go straight to checkout (slot is held while paying).
      // Free → open the new appointment. (No Alert: it does nothing on web.)
      router.replace({
        pathname: data.payment_required ? "/(patient)/payment" : "/(patient)/appointment-detail",
        params: { appointment_id: data.appointment._id, doctor_name: doctor_name ?? "" },
      } as any);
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
                  onPress={() => setSelectedDate(item.date)}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {/* Step 2: time */}
        {selectedDate && (
          <View style={s.section}>
            <Text style={s.step} accessibilityRole="header">2. Choose a time</Text>
            <Text style={t.caption}>{formatFullDate(selectedDate)}</Text>
            {slotsLoading ? (
              <ActivityIndicator color={color.primary} style={{ marginVertical: 20 }} accessibilityLabel="Loading times" />
            ) : slotsError ? (
              <Notice tone="danger">{slotsError}</Notice>
            ) : slots.length === 0 ? (
              <Text style={[t.body, { color: color.muted }]}>No times left on this day. Choose another day.</Text>
            ) : (
              <View style={slotS.grid} accessibilityRole="radiogroup">
                {slots.map((slot, i) => (
                  <SlotPill
                    key={i}
                    slot={slot}
                    selected={selectedSlot?.start_time === slot.start_time}
                    capacityMode={slotsCapacityMode}
                    spotsLeft={slotsSpotsLeft ?? undefined}
                    onPress={() => setSelectedSlot(slot)}
                  />
                ))}
              </View>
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
              <SummaryRow label="Time" value={`${selectedSlot.start_time} to ${selectedSlot.end_time}`} />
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
                ? "We hold this time while you pay. An admin then checks the payment and confirms your appointment. If it isn't approved, the fee is refunded."
                : "An admin reviews your request before the doctor is told about it."}
            </Text>
          </View>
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
  summary: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: space.lg, minHeight: 52, paddingVertical: space.sm },
  summaryDivider: { borderBottomWidth: 1, borderBottomColor: color.line },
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

const slotS = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  pill: {
    flexGrow: 1,
    flexBasis: "30%",
    minHeight: 48,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  pillSelected: { backgroundColor: color.navy, borderColor: color.navy },
});
