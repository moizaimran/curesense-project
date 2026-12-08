import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  Pressable,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar, Button, EmptyState, StatusText } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, shadow, space, type } from "@/constants/theme";
import AppointmentFilterPanel from "@/components/appointments/AppointmentFilterPanel";
import FilterChips from "@/components/reports/FilterChips";
import NoResults from "@/components/reports/NoResults";
import ReportSearchBar from "@/components/reports/ReportSearchBar";
import {
  appointmentChips,
  ApptFilters,
  applyAppointmentFilters,
  DEFAULT_APPT_FILTERS,
  specialtiesIn,
} from "@/utils/appointmentFilters";
import { connectSocket } from "@/utils/socket";
import { setUnreadFromList } from "@/utils/unreadReplies";
import { isUnseenCompleted, setUnseenFromList, useUnseenCompleted } from "@/utils/unseenCompleted";

// ── Types ──────────────────────────────────────────────────────────────────────

interface Appointment {
  _id: string;
  status: "pending_admin_review" | "confirmed" | "completed" | "cancelled" | "rejected" | "no_show";
  has_unread_patient_query: boolean; // patient's message the doctor hasn't read
  has_unread_doctor_reply?: boolean; // doctor's reply the patient hasn't read
  patient_seen_completed_at?: string | null;
  requested_slot: { date: string; start_time: string; end_time: string } | null;
  doctor_id: {
    _id: string;
    specialty: string;
    hospital_clinic: string;
    profile_photo_url?: string;
    user_id?: { name?: string } | null;
  } | null;
  report_id: { _id: string } | string | null;
  session_name?: string | null;
  feedback: { notes?: string } | null;
  queries: unknown[];
}

type TabKey = "ongoing" | "pending" | "completed" | "cancelled";

// ── Helpers ────────────────────────────────────────────────────────────────────

function slotDay(slot: Appointment["requested_slot"]) {
  if (!slot) return null;
  const d = new Date(slot.date);
  return {
    weekday: d.toLocaleDateString("en-GB", { weekday: "short" }),
    day: d.toLocaleDateString("en-GB", { day: "numeric" }),
    month: d.toLocaleDateString("en-GB", { month: "short" }),
  };
}

function doctorDisplayName(name?: string) {
  if (!name) return "Your doctor";
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
}

function DoctorAvatar({ name, photo }: { name?: string; photo?: string }) {
  if (photo) return <Image source={{ uri: photo }} style={s.avatar} />;
  return <Avatar name={name} size={44} />;
}

// ── Appointment card ───────────────────────────────────────────────────────────
// Date first, like a paper diary: when is the thing a patient scans for.

function NewDot() {
  return (
    <View style={s.newDot} accessibilityLabel="New">
      <Text style={s.newDotText}>New</Text>
    </View>
  );
}

function ApptCard({ appt, onPress }: { appt: Appointment; onPress: () => void }) {
  const slot = appt.requested_slot;
  const day = slotDay(slot);
  const name = doctorDisplayName(appt.doctor_id?.user_id?.name);

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && { backgroundColor: color.surfaceAlt }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}${day ? `, ${day.weekday} ${day.day} ${day.month}` : ""}`}
    >
      <View style={s.dateCol}>
        {day ? (
          <>
            <Text style={s.dateWeekday}>{day.weekday}</Text>
            <Text style={s.dateDay}>{day.day}</Text>
            <Text style={s.dateMonth}>{day.month}</Text>
          </>
        ) : (
          <Ionicons name="calendar-outline" size={24} color={color.faint} />
        )}
      </View>

      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={s.doctorRow}>
          <DoctorAvatar name={appt.doctor_id?.user_id?.name} photo={appt.doctor_id?.profile_photo_url} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={type.heading} numberOfLines={1}>{name}</Text>
            <Text style={[type.caption, { color: color.muted }]} numberOfLines={1}>
              {[appt.doctor_id?.specialty ?? "Doctor", appt.doctor_id?.hospital_clinic].filter(Boolean).join(", ")}
            </Text>
          </View>
        </View>

        <View style={s.metaRow}>
          <StatusText value={appt.status} />
          {slot && <Text style={type.caption}>{slot.start_time} to {slot.end_time}</Text>}
        </View>

        {!!appt.session_name && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name="document-text-outline" size={11} color={color.muted} />
            <Text style={[type.caption, { color: color.muted }]} numberOfLines={1}>{appt.session_name}</Text>
          </View>
        )}

        {appt.has_unread_doctor_reply && (
          <View style={s.unread}>
            <View style={s.unreadDot} />
            <Text style={[type.label, { color: color.primary }]}>New reply from your doctor</Text>
          </View>
        )}

        {appt.status === "completed" && isUnseenCompleted(appt._id, appt.patient_seen_completed_at) && <NewDot />}

        {appt.status === "completed" && !!appt.feedback?.notes && (
          <Text style={[type.caption, { color: color.inkSoft }]} numberOfLines={2}>
            Doctor's note: {appt.feedback.notes}
          </Text>
        )}
      </View>

      <Ionicons name="chevron-forward" size={20} color={color.disabled} style={{ alignSelf: "center" }} />
    </Pressable>
  );
}

const ListGap = () => <View style={{ height: space.md }} />;

// ── Status tabs ────────────────────────────────────────────────────────────────

function TabPill({ label, active, count, newBadge, onPress }: { label: string; active: boolean; count?: number; newBadge?: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[s.tab, active && s.tabActive]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={newBadge ? `${label}, new` : count ? `${label}, ${count}` : label}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}>
        <Text
          style={[s.tabText, active && s.tabTextActive]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
        >
          {label}
        </Text>
        {!!count && (
          <Text style={[s.tabCount, active && s.tabCountActive, newBadge && s.tabCountNew]}>
            {count}
          </Text>
        )}
        {newBadge && !count && <View style={s.tabNewDot} />}
      </View>
    </Pressable>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function AppointmentsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const unseenCompleted = useUnseenCompleted();

  const [all, setAll] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("ongoing");

  // Search + filters (applied on top of the status tabs)
  const [filters, setFilters] = useState<ApptFilters>(DEFAULT_APPT_FILTERS);
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const set = useCallback((patch: Partial<ApptFilters>) => setFilters((f) => ({ ...f, ...patch })), []);
  useEffect(() => {
    const t = setTimeout(() => set({ q: search }), 250);
    return () => clearTimeout(t);
  }, [search, set]);
  function resetFilters() {
    setSearch("");
    setFilters(DEFAULT_APPT_FILTERS);
  }

  const fetchData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(
        `${API_URL}/api/appointments/my`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error("Failed to load appointments");
      const data: Appointment[] = await res.json();
      // Sort unread doctor replies to the top within each group
      data.sort((a, b) => (b.has_unread_doctor_reply ? 1 : 0) - (a.has_unread_doctor_reply ? 1 : 0));
      setAll(data);
      setUnreadFromList(data);
      setUnseenFromList(data);
    } catch (e: any) {
      setError(e.message ?? "Could not load appointments");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Re-fetch every time this tab comes into focus — handles the case where the
  // patient just booked an appointment and was router.replace-d here from another screen.
  useFocusEffect(useCallback(() => { fetchData(); }, [fetchData]));

  // While this screen is open, a doctor reply shows its "Unread reply" badge straight away
  useFocusEffect(useCallback(() => {
    const socket = connectSocket();
    const onActivity = (p: any) => { if (p?.from === "doctor") void fetchData(true); };
    socket.on("conversation:activity", onActivity);
    return () => { socket.off("conversation:activity", onActivity); };
  }, [fetchData]));

  const TAB_FILTER: Record<TabKey, (a: Appointment) => boolean> = {
    ongoing:   (a) => a.status === "confirmed",
    pending:   (a) => a.status === "pending_admin_review",
    completed: (a) => a.status === "completed",
    cancelled: (a) => a.status === "cancelled" || a.status === "rejected" || a.status === "no_show",
  };

  // Filters first, then the tab — so each tab's count reflects the filters
  const base = applyAppointmentFilters(all, filters);
  const visible = base.filter(TAB_FILTER[activeTab]);
  const counts = {
    ongoing:   base.filter(TAB_FILTER.ongoing).length,
    pending:   base.filter(TAB_FILTER.pending).length,
    completed: base.filter(TAB_FILTER.completed).length,
    cancelled: base.filter(TAB_FILTER.cancelled).length,
  };
  const chips = appointmentChips(filters);
  const filtering = chips.length > 0 || !!filters.q.trim();

  function openAppointment(appt: Appointment) {
    router.push({
      pathname: "/(patient)/appointment-detail",
      params: { appointment_id: appt._id },
    } as any);
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <StatusBar style="dark" />

      <View style={[s.header, { paddingTop: insets.top + space.lg }]}>
        <Text style={[type.display, { flex: 1 }]} accessibilityRole="header">Appointments</Text>
      </View>

      {all.length > 0 && (
        <View style={s.filterArea}>
          <ReportSearchBar
            value={search}
            onChangeText={setSearch}
            filtersOpen={filtersOpen}
            activeFilterCount={chips.length}
            onToggleFilters={() => setFiltersOpen((o) => !o)}
            placeholder="Search doctor, specialty or hospital"
            label="Search appointments"
          />
          {filtersOpen && (
            <AppointmentFilterPanel filters={filters} set={set} onReset={resetFilters} specialties={specialtiesIn(all)} />
          )}
          <FilterChips chips={chips} onRemove={(c) => set(c.reset)} onClearAll={resetFilters} />
          {filtering && (
            <Text style={[type.label, { marginTop: space.sm }]} accessibilityLiveRegion="polite">
              {base.length} of {all.length} appointment{all.length === 1 ? "" : "s"} match
            </Text>
          )}
        </View>
      )}

      <View style={s.tabBar}>
        <View style={s.tabContent} accessibilityRole="tablist">
          {(["ongoing", "pending", "completed", "cancelled"] as TabKey[]).map((key) => (
            <TabPill
              key={key}
              label={key.charAt(0).toUpperCase() + key.slice(1)}
              active={activeTab === key}
              // For the Completed tab: show unseen count in danger colour while
              // there are new ones; fall back to the total once all are seen.
              count={key === "completed" && unseenCompleted > 0 ? unseenCompleted : counts[key]}
              newBadge={key === "completed" && unseenCompleted > 0}
              onPress={() => setActiveTab(key)}
            />
          ))}
        </View>
      </View>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={color.primary} size="large" />
        </View>
      ) : error ? (
        <View style={s.center}>
          <EmptyState
            icon="cloud-offline-outline"
            title="Your appointments didn't load"
            message="Check your connection, then try again."
            action={<Button label="Try again" icon="refresh" onPress={() => fetchData()} style={{ marginTop: space.md }} />}
          />
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(appt) => appt._id}
          renderItem={({ item }) => <ApptCard appt={item} onPress={() => openAppointment(item)} />}
          ItemSeparatorComponent={ListGap}
          initialNumToRender={8}
          windowSize={7}
          contentContainerStyle={[s.list, { paddingBottom: space.xxl }]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} tintColor={color.primary} />}
          ListEmptyComponent={
          filtering ? (
            <NoResults onReset={resetFilters} noun="appointments" />
          ) : (
            <EmptyState
              icon="calendar-outline"
              title={
                activeTab === "ongoing" ? "No upcoming appointments" :
                activeTab === "pending" ? "No requests waiting" :
                activeTab === "completed" ? "No past appointments yet" :
                "Nothing cancelled"
              }
              message={
                activeTab === "ongoing" || activeTab === "pending"
                  ? "Book a doctor from your consultation report. Start a consultation to get one."
                  : undefined
              }
              action={
                activeTab === "ongoing" || activeTab === "pending" ? (
                  <Button label="Start a consultation" icon="mic" onPress={() => router.navigate("/(patient)/(tabs)/interview" as any)} style={{ marginTop: space.md }} />
                ) : undefined
              }
            />
          )
          }
        />
      )}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: layout.gutter, paddingBottom: space.md },
  filterArea: { paddingHorizontal: layout.gutter, paddingBottom: space.md },

  tabBar: { borderBottomWidth: 1, borderBottomColor: color.line },
  // Four equal tabs that always fit the width (no sideways scrolling)
  tabContent: { flexDirection: "row", paddingHorizontal: space.sm, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  tab: {
    flex: 1,
    minHeight: layout.tapTarget,
    paddingHorizontal: 2,
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  tabActive: { borderBottomColor: color.navy },
  tabText: { ...type.body, color: color.muted, flexShrink: 1 },
  tabTextActive: { fontFamily: font.bold, color: color.navy },
  tabCount: {
    ...type.caption,
    color: color.muted,
    backgroundColor: color.surfaceAlt,
    borderRadius: radius.pill,
    minWidth: 22,
    paddingHorizontal: 6,
    textAlign: "center",
    overflow: "hidden",
  },
  tabCountActive: { color: color.onPrimary, backgroundColor: color.navy },
  tabCountNew: { color: color.onPrimary, backgroundColor: color.danger },

  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl },
  list: { paddingHorizontal: layout.gutter, paddingTop: space.lg, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },

  card: {
    flexDirection: "row",
    gap: space.md,
    padding: space.lg,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow,
  },
  dateCol: {
    width: 56,
    alignItems: "center",
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    backgroundColor: color.primarySoft,
    alignSelf: "flex-start",
  },
  dateWeekday: { ...type.caption, color: color.primary, fontFamily: font.semibold },
  dateDay: { fontFamily: font.bold, fontSize: 24, lineHeight: 28, color: color.navy },
  dateMonth: { ...type.caption, color: color.navy },

  doctorRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.surfaceAlt },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.md },
  unread: { flexDirection: "row", alignItems: "center", gap: 6 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.primary },

  // "New" pill on unseen completed appointment cards
  newDot: {
    alignSelf: "flex-start",
    backgroundColor: color.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  newDotText: { ...type.caption, color: color.primary, fontFamily: font.semibold },

  // Dot on the "Completed" tab pill when there are unseen items
  tabNewDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.danger },
});
