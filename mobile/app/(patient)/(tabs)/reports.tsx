import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, EmptyState } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, shadow, space, type } from "@/constants/theme";
import FilterChips from "@/components/reports/FilterChips";
import FilterPanel from "@/components/reports/FilterPanel";
import NoResults from "@/components/reports/NoResults";
import ReportSearchBar from "@/components/reports/ReportSearchBar";
import StatusTabs from "@/components/reports/StatusTabs";
import { confirmAction, notify } from "@/utils/confirm";
import {
  activeChips,
  buildQuery,
  Chip,
  DEFAULT_FILTERS,
  hasAnyFilter,
  ReportFilters,
  StatusTab,
} from "@/utils/reportFilters";

// ── Types ──────────────────────────────────────────────────────────────────────

interface Session {
  _id: string;
  status: "in_progress" | "completed" | "abandoned" | "failed";
  session_name: string;
  turn_count: number;
  started_at: string;
  completed_at: string | null;
  last_activity_at: string;
}

interface Report {
  _id: string;
  session_id: string;
  appointment_id: string | null;
  patient_summary: {
    referralSpecialty: string;
  };
}

// One row from GET /api/sessions/patient/:id/history
interface HistoryRow extends Session {
  report: { _id: string; appointment_id: string | null; referral_specialty: string } | null;
  appointment: { _id: string; status: string; date: string | null; doctor_name: string } | null;
}

const PAGE_SIZE = 30;

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function hoursLeft(last_activity_at: string) {
  const elapsed = (Date.now() - new Date(last_activity_at).getTime()) / 36e5;
  const left = Math.max(0, 48 - elapsed);

  if (left < 1) return `${Math.round(left * 60)}m remaining`;

  return `${Math.floor(left)}h ${Math.round((left % 1) * 60)}m remaining`;
}

// ── Screen ─────────────────────────────────────────────────────────────────────

// "…" menu for a report card. Only one action today: remove (confirmed next).
function openMoreMenu(title: string, onRemove: () => void) {
  const removeLabel = "Remove from my reports";
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [removeLabel, "Cancel"], destructiveButtonIndex: 0, cancelButtonIndex: 1 },
      (i) => { if (i === 0) onRemove(); },
    );
  } else if (Platform.OS === "web") {
    onRemove(); // the confirm dialog that follows is the menu on web
  } else {
    Alert.alert(title, undefined, [
      { text: removeLabel, style: "destructive", onPress: onRemove },
      { text: "Cancel", style: "cancel" },
    ]);
  }
}

export default function ReportsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [sessions, setSessions] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);

  // Filters
  const [filters, setFilters] = useState<ReportFilters>(DEFAULT_FILTERS);
  const [search, setSearch] = useState(""); // debounced into filters.q
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [counts, setCounts] = useState<Partial<Record<StatusTab, number>>>({});
  const [referredOptions, setReferredOptions] = useState<string[]>([]);
  const [total, setTotal] = useState(0); // matching the current filters
  const [totalAll, setTotalAll] = useState(0); // all of the patient's consultations
  const [page, setPage] = useState(1);
  const requestId = useRef(0);

  const set = useCallback(
    (patch: Partial<ReportFilters>) => setFilters((f) => ({ ...f, ...patch })),
    [],
  );

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => set({ q: search }), 350);
    return () => clearTimeout(t);
  }, [search, set]);

  const fetchData = useCallback(
    async (isRefresh = false, nextPage = 1) => {
      const myId = ++requestId.current; // ignore responses to superseded requests
      if (nextPage > 1) setLoadingMore(true);
      else if (isRefresh) setRefreshing(true);

      setError("");

      try {
        const token = await Storage.getAuthToken();
        const patient_id = await Storage.getItemAsync("patient_id");

        const res = await fetch(
          `${API_URL}/api/sessions/patient/${patient_id}/history?${buildQuery(filters, nextPage, PAGE_SIZE)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Failed to load reports");
        if (myId !== requestId.current) return;

        setSessions((prev) => (nextPage > 1 ? [...prev, ...data.results] : data.results));
        setCounts(data.counts ?? {});
        setReferredOptions(data.options?.specialties ?? []);
        setTotal(data.total ?? 0);
        setTotalAll(data.total_all ?? 0);
        setPage(nextPage);
      } catch (e: any) {
        if (myId === requestId.current) setError(e.message ?? "Failed to load data");
      } finally {
        if (myId === requestId.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [filters],
  );

  // Refetch whenever the filters change (status, search, advanced filters, sort)
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Refresh every time the tab gains focus. Also fires a second time after
  // 3 seconds to catch reports that were still generating on the backend
  // (finalize pipeline can take 2-5 s after the interview ends).
  useFocusEffect(useCallback(() => {
    fetchData();
    const delayed = setTimeout(() => fetchData(), 3000);
    return () => clearTimeout(delayed);
  }, [fetchData]));

  function resetFilters() {
    setSearch("");
    setFilters(DEFAULT_FILTERS);
  }

  function removeChip(chip: Chip) {
    set(chip.reset);
  }

  async function handleDelete(sessionId: string) {
    const ok = await confirmAction(
      "Remove Session",
      "This will hide the session and its report from your records. The data is retained securely. This cannot be undone.",
      "Remove",
    );
    if (!ok) return;

    setDeleting(sessionId);
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/sessions/${sessionId}/delete`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to remove session");
      setSessions((prev) => prev.filter((s) => s._id !== sessionId));
      fetchData(); // refresh counts and totals
    } catch {
      notify("Error", "Could not remove session. Please try again.");
    } finally {
      setDeleting(null);
    }
  }

  // Cards read the report summary in the same shape as before
  const reportBySession: Record<string, Report> = Object.fromEntries(
    sessions
      .filter((r) => r.report)
      .map((r) => [
        r._id,
        {
          _id: r.report!._id,
          session_id: r._id,
          appointment_id: r.report!.appointment_id,
          patient_summary: { referralSpecialty: r.report!.referral_specialty },
        },
      ]),
  );

  const active = sessions.filter((s) => s.status === "in_progress");

  const completed = sessions.filter((s) => s.status === "completed");

  const expired = sessions.filter(
    (s) => s.status === "abandoned" || s.status === "failed",
  );

  const chips = activeChips(filters);
  const filtering = hasAnyFilter(filters);

  // ── Loading ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={[s.center, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" />
        <Text style={[type.body, { color: color.muted, marginTop: space.md }]}>Loading your reports</Text>
      </View>
    );
  }

  // Virtualised: only rows on screen are rendered, however long the history gets
  const sections = [
    { key: "active", title: "In progress", data: active },
    { key: "completed", title: "Completed", data: completed },
    { key: "expired", title: "Ended without a report", data: expired },
  ].filter((sec) => sec.data.length > 0);

  const resume = (id: string) =>
    router.navigate({ pathname: "/(patient)/(tabs)/interview", params: { resumeSessionId: id } } as any);
  const openReport = (id: string) => router.push({ pathname: "/report-sheet", params: { session_id: id } } as any);

  const header = (
    <View>
      <Text style={type.display} accessibilityRole="header">Reports</Text>
      <Text style={[type.body, { color: color.muted, marginTop: 2 }]}>
        {totalAll === 0 ? "Your consultations and their reports." : `${totalAll} consultation${totalAll === 1 ? "" : "s"}`}
      </Text>

      {totalAll > 0 && (
        <View style={{ marginTop: space.lg }}>
          <ReportSearchBar
            value={search}
            onChangeText={setSearch}
            filtersOpen={filtersOpen}
            activeFilterCount={chips.length}
            onToggleFilters={() => setFiltersOpen((o) => !o)}
          />
          <View style={{ marginTop: space.md }}>
            <StatusTabs value={filters.status} counts={counts} onChange={(status) => set({ status })} />
          </View>
          {filtersOpen && <FilterPanel filters={filters} set={set} onReset={resetFilters} referredOptions={referredOptions} />}
          <FilterChips chips={chips} onRemove={removeChip} onClearAll={resetFilters} />
          {filtering && (
            <Text style={[type.label, { marginTop: space.sm }]} accessibilityLiveRegion="polite">
              {total} of {totalAll} match
            </Text>
          )}
        </View>
      )}

      {!!error && (
        <View style={s.errorBox} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={22} color={color.dangerText} />
          <Text style={[type.body, { flex: 1, color: color.dangerText }]}>Your reports didn't load. Check your connection.</Text>
          <Button label="Try again" variant="secondary" compact onPress={() => fetchData()} />
        </View>
      )}
    </View>
  );

  const empty =
    error ? null : totalAll === 0 ? (
      <EmptyState
        icon="document-text-outline"
        title="No reports yet"
        message="After a consultation, your report appears here for you and your doctor."
        action={
          <Button
            label="Start a consultation"
            icon="mic"
            onPress={() => router.navigate("/(patient)/(tabs)/interview" as any)}
            style={{ marginTop: space.md }}
          />
        }
      />
    ) : (
      <NoResults onReset={resetFilters} />
    );

  const footer = (
    <View style={{ gap: space.lg, marginTop: space.lg }}>
      {sessions.length < total && (
        <Button
          label={`Show ${Math.min(PAGE_SIZE, total - sessions.length)} more`}
          variant="secondary"
          loading={loadingMore}
          onPress={() => fetchData(false, page + 1)}
        />
      )}
      {sessions.length > 0 && (
        <View style={s.privacy}>
          <Ionicons name="lock-closed-outline" size={16} color={color.faint} />
          <Text style={[type.caption, { flex: 1 }]}>Only you and your assigned doctor can see these reports.</Text>
        </View>
      )}
    </View>
  );

  return (
    <View style={s.screen}>
      <StatusBar style="dark" />
      <SectionList
        sections={sections}
        keyExtractor={(item) => item._id}
        // Header (search, filters, errors) and rows depend on state beyond `sections`
        extraData={{ filtersOpen, search, filters, error, deleting, loadingMore, total }}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[s.content, { paddingTop: insets.top + space.lg, paddingBottom: space.xxl }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={10}
        windowSize={7}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} tintColor={color.primary} />}
        renderSectionHeader={({ section }) => (
          <Text style={s.sectionTitle} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        renderItem={({ item: sess, section }) => {
          const busy = deleting === sess._id;
          // Removing is rare and destructive, so it sits behind a "…" menu (then a confirm)
          const del = (
            <Pressable
              onPress={() => openMoreMenu(sess.session_name || "Consultation", () => handleDelete(sess._id))}
              disabled={busy}
              hitSlop={4}
              style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: color.surfaceAlt }]}
              accessibilityRole="button"
              accessibilityLabel={`More options for ${sess.session_name || "this consultation"}`}
            >
              {busy ? <ActivityIndicator size="small" color={color.primary} /> : <Ionicons name="ellipsis-horizontal" size={20} color={color.muted} />}
            </Pressable>
          );
          const name = sess.session_name || "Consultation";

          if (section.key === "active") {
            return (
              <View style={[s.card, s.cardActive]}>
                <View style={s.cardTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={type.heading} numberOfLines={2}>{name}</Text>
                    <Text style={type.caption}>Started {fmtDate(sess.started_at)}</Text>
                  </View>
                  {del}
                </View>
                <Text style={[type.body, { color: color.inkSoft }]}>
                  {sess.turn_count} question{sess.turn_count === 1 ? "" : "s"} answered.{" "}
                  <Text style={{ color: color.warningText, fontFamily: font.semibold }}>
                    {hoursLeft(sess.last_activity_at).replace("remaining", "left to finish")}
                  </Text>
                </Text>
                <Button label="Continue consultation" icon="mic" onPress={() => resume(sess._id)} />
              </View>
            );
          }

          if (section.key === "completed") {
            const report = reportBySession[sess._id];
            // The "…" button sits beside (not inside) the card's open-report
            // button: a button may not contain another button on the web.
            return (
              <View style={[s.card, s.cardShell]}>
              <Pressable
                style={({ pressed }) => [s.cardPress, pressed && { backgroundColor: color.surfaceAlt }]}
                onPress={() => openReport(sess._id)}
                accessibilityRole="button"
                accessibilityLabel={`Open report: ${name}`}
              >
                <View style={s.cardTop}>
                  <View style={{ flex: 1, minWidth: 0, paddingRight: layout.tapTarget }}>
                    <Text style={type.heading} numberOfLines={2}>{name}</Text>
                    <Text style={type.caption}>{fmtDate(sess.completed_at ?? sess.started_at)}</Text>
                  </View>
                </View>
                {(() => {
                  const TERMINAL = ["cancelled", "rejected", "no_show"];
                  const apptActive = !!report?.appointment_id && !TERMINAL.includes(sess.appointment?.status ?? "");
                  const hasReferral = !!report?.patient_summary?.referralSpecialty;
                  if (!hasReferral && !apptActive) return null;
                  return (
                    <View style={s.facts}>
                      {hasReferral && (
                        <Text style={s.fact}>Referred to {report!.patient_summary.referralSpecialty}</Text>
                      )}
                      {apptActive && sess.appointment && (
                        <Pressable onPress={() => router.push({ pathname: "/(patient)/appointment-detail", params: { appointment_id: sess.appointment!._id } } as any)}>
                          <Text style={[s.fact, s.factGood]}>
                            {sess.appointment.status === "confirmed"           ? "Appointment confirmed ›"  :
                             sess.appointment.status === "pending_admin_review" ? "Appointment pending ›"    :
                             sess.appointment.status === "completed"            ? "Appointment completed ›"  :
                                                                                  "Appointment booked ›"}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })()}
                <View style={s.openRow}>
                  <Text style={[type.bodyStrong, { color: color.primary }]}>Open report</Text>
                  <Ionicons name="chevron-forward" size={18} color={color.primary} />
                </View>
              </Pressable>
              <View style={s.cardMore}>{del}</View>
              </View>
            );
          }

          return (
            <View style={[s.card, s.cardQuiet]}>
              <View style={s.cardTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[type.heading, { color: color.inkSoft }]} numberOfLines={2}>{name}</Text>
                  <Text style={type.caption}>{fmtDate(sess.started_at)}</Text>
                </View>
                {del}
              </View>
              <Text style={[type.body, { color: color.muted }]}>
                {sess.status === "failed"
                  ? `You answered ${sess.turn_count} question${sess.turn_count === 1 ? "" : "s"}, but the report couldn't be made. Start a new consultation to try again.`
                  : `This consultation timed out after ${sess.turn_count} question${sess.turn_count === 1 ? "" : "s"}, so there's no report.`}
              </Text>
            </View>
          );
        }}
      />
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, backgroundColor: color.bg, alignItems: "center", justifyContent: "center", padding: space.xl },
  content: { paddingHorizontal: layout.gutter, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },

  sectionTitle: { ...type.heading, marginTop: space.xl, marginBottom: space.md },

  card: {
    gap: space.md,
    padding: space.lg,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow,
  },
  cardActive: { borderLeftWidth: 4, borderLeftColor: color.warning },
  cardQuiet: { backgroundColor: color.surfaceAlt, shadowOpacity: 0, elevation: 0 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  // Completed card: outer frame, full-size open-report button, "…" in the corner
  cardShell: { padding: 0, gap: 0, overflow: "hidden" },
  cardPress: { gap: space.md, padding: space.lg },
  cardMore: { position: "absolute", top: space.lg, right: space.lg },
  iconBtn: {
    width: layout.tapTarget,
    height: layout.tapTarget,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -space.sm,
    marginRight: -space.sm,
  },

  facts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  fact: {
    ...type.label,
    color: color.navy,
    backgroundColor: color.primarySoft,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  factGood: { color: color.successText, backgroundColor: color.successSoft },
  openRow: { flexDirection: "row", alignItems: "center", gap: 2, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },

  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.lg,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerLine,
  },
  privacy: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
