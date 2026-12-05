import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Group, PanelShell, Pill } from "@/components/filters/FilterBits";
import { Button, EmptyState, ScreenHeader } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, type as t } from "@/constants/theme";
import { formatPKR } from "@/utils/payment";
import { cleanFee, customFeeProblem, FeePreset, feeIsActive, feeParams } from "@/utils/feeFilter";

// ── Types ──────────────────────────────────────────────────────────────────────

interface DoctorProfile {
  _id: string;
  user_id: { name: string } | null;
  specialty: string;
  sub_specialty: string;
  gender: "male" | "female";
  location: { city: string; country: string };
  contact: { phone: string; email: string };
  education: { degree: string; institution: string; year: number }[];
  experience_years: number;
  hospital_clinic: string;
  rating?: { average: number; count: number };
  consultation_fee?: number;
  profile_photo_url?: string;
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function doctorName(doc: DoctorProfile) {
  return doc.user_id?.name || "Dr. (Name unavailable)";
}

function topDegree(education: DoctorProfile["education"]) {
  if (!education?.length) return null;
  const sorted = [...education].sort((a, b) => b.year - a.year);
  return `${sorted[0].degree}, ${sorted[0].institution}`;
}

// ── Doctor card ────────────────────────────────────────────────────────────────

function DoctorCard({
  doc,
  onPress,
}: {
  doc: DoctorProfile;
  onPress: () => void;
}) {
  const name = `Dr. ${doctorName(doc)}`;
  const rating = doc.rating?.count ? `${doc.rating.average.toFixed(1)} (${doc.rating.count})` : "New";
  const fee = doc.consultation_fee ? formatPKR(doc.consultation_fee) : "Free";
  const degree = topDegree(doc.education);
  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && { borderColor: color.primaryLine, backgroundColor: color.primarySoft }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${doc.specialty}. Fee ${fee}. Rating ${rating}.`}
      accessibilityHint="Opens booking"
    >
      <View style={s.cardHeader}>
        {doc.profile_photo_url ? (
          <Image source={{ uri: doc.profile_photo_url }} style={s.avatar} accessibilityLabel={`Photo of Dr. ${doctorName(doc)}`} />
        ) : (
          <View style={[s.avatar, s.avatarEmpty]}>
            <Text style={s.avatarText}>{doctorName(doc).charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={t.heading} numberOfLines={1}>{name}</Text>
          <Text style={[t.body, { color: color.muted }]} numberOfLines={1}>
            {doc.specialty}
            {doc.sub_specialty ? `, ${doc.sub_specialty}` : ""}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={color.disabled} />
      </View>

      <View style={s.facts}>
        <Fact label="Fee" value={fee} />
        <Fact label="Rating" value={rating} icon={doc.rating?.count ? "star" : undefined} />
        {doc.experience_years > 0 && <Fact label="Experience" value={`${doc.experience_years} yrs`} />}
      </View>

      {(doc.hospital_clinic || doc.location?.city) ? (
        <View style={s.line}>
          <Ionicons name="business-outline" size={16} color={color.faint} />
          <Text style={[t.caption, { flex: 1 }]} numberOfLines={1}>
            {[doc.hospital_clinic, doc.location?.city].filter(Boolean).join(", ")}
          </Text>
        </View>
      ) : null}
      {degree ? (
        <View style={s.line}>
          <Ionicons name="school-outline" size={16} color={color.faint} />
          <Text style={[t.caption, { flex: 1 }]} numberOfLines={1}>{degree}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function Fact({ label, value, icon }: { label: string; value: string; icon?: React.ComponentProps<typeof Ionicons>["name"] }) {
  return (
    <View style={s.fact}>
      <Text style={t.caption}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {icon && <Ionicons name={icon} size={14} color={color.warning} />}
        <Text style={t.bodyStrong}>{value}</Text>
      </View>
    </View>
  );
}

// ── Filter options ─────────────────────────────────────────────────────────────

type Option<T extends string> = { value: T; label: string };

const EXPERIENCE_OPTIONS: Option<"" | "5" | "10" | "15">[] = [
  { value: "", label: "Any experience" },
  { value: "5", label: "5+ yrs" },
  { value: "10", label: "10+ yrs" },
  { value: "15", label: "15+ yrs" },
];

const AVAILABILITY_OPTIONS: Option<"" | "today" | "tomorrow">[] = [
  { value: "", label: "Any day" },
  { value: "today", label: "Available today" },
  { value: "tomorrow", label: "Available tomorrow" },
];

type RatingValue = "" | "5" | "4" | "3" | "2" | "1";
const RATING_OPTIONS: Option<RatingValue>[] = [
  { value: "", label: "Any rating" },
  { value: "5", label: "5★" },
  { value: "4", label: "4★ & up" },
  { value: "3", label: "3★ & up" },
  { value: "2", label: "2★ & up" },
  { value: "1", label: "1★ & up" },
];

const FEE_OPTIONS: Option<FeePreset>[] = [
  { value: "", label: "Any fee" },
  { value: "1000", label: "Up to Rs 1,000" },
  { value: "2000", label: "Up to Rs 2,000" },
  { value: "3000", label: "Up to Rs 3,000" },
  { value: "custom", label: "Custom" },
];

const SORT_OPTIONS: Option<"experience" | "rating" | "fee_low" | "newest">[] = [
  { value: "experience", label: "Most experienced" },
  { value: "rating", label: "Highest rated" },
  { value: "fee_low", label: "Lowest fee" },
  { value: "newest", label: "Newest on CureSense" },
];

// Local calendar date (YYYY-MM-DD) `offset` days from today.
function localDate(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function PillRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <>
      {options.map((o) => (
        <Pill key={o.value || "any"} label={o.label} active={value === o.value} onPress={() => onChange(o.value)} />
      ))}
    </>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function FindDoctorScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { report_id, specialty, session_id } = useLocalSearchParams<{
    report_id: string;
    specialty: string;
    session_id: string;
  }>();

  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(specialty ?? "");
  const [cityFilter, setCityFilter] = useState("");
  const [genderFilter, setGenderFilter] = useState<"" | "male" | "female">("");
  const [minExperience, setMinExperience] = useState<"" | "5" | "10" | "15">("");
  const [availability, setAvailability] = useState<"" | "today" | "tomorrow">("");
  const [minRating, setMinRating] = useState<RatingValue>("");
  const [feePreset, setFeePreset] = useState<FeePreset>("");
  const [feeMin, setFeeMin] = useState("");   // custom range, digits only
  const [feeMax, setFeeMax] = useState("");
  const feeProblem = feePreset === "custom" ? customFeeProblem(feeMin, feeMax) : "";
  const feeQuery = JSON.stringify(feeParams(feePreset, feeMin, feeMax)); // refetch only when the applied range changes
  const [sort, setSort] = useState<"experience" | "rating" | "fee_low" | "newest">("experience");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [page, setPage] = useState(1);

  // Count of active "more filters" — shown on the toggle button
  const extraFilterCount =
    (minExperience ? 1 : 0) + (availability ? 1 : 0) + (minRating ? 1 : 0) + (feeIsActive(feePreset, feeMin, feeMax) ? 1 : 0) + (sort !== "experience" ? 1 : 0);
  const [total, setTotal] = useState(0);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Monotonically-increasing ID — each new fetch increments it; stale responses
  // whose ID doesn't match the current one are silently discarded.
  const requestIdRef = useRef(0);

  useEffect(() => {
    setPage(1);
    setDoctors([]);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchDoctors(1, true), 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search, cityFilter, genderFilter, minExperience, availability, minRating, feeQuery, sort]);

  async function fetchDoctors(targetPage: number, reset = false) {
    // Stamp this request; any earlier in-flight request that completes later
    // will see a different ID and discard its result.
    const myId = ++requestIdRef.current;

    if (reset) setLoading(true);
    else setLoadingMore(true);
    setError("");
    try {
      const token = await Storage.getAuthToken();
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: "20",
      });
      // `q` matches doctor name, specialty or hospital
      if (search.trim()) params.set("q", search.trim());
      if (cityFilter.trim()) params.set("city", cityFilter.trim());
      if (genderFilter) params.set("gender", genderFilter);
      if (minExperience) params.set("min_experience", minExperience);
      if (availability) params.set("available_on", localDate(availability === "today" ? 0 : 1));
      if (minRating) params.set("min_rating", minRating);
      for (const [k, v] of Object.entries(feeParams(feePreset, feeMin, feeMax))) params.set(k, v);
      params.set("sort", sort);

      const res = await fetch(`${API_URL}/api/doctors?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to load doctors");
      const data = await res.json();

      // Discard if a newer request has already superseded this one
      if (myId !== requestIdRef.current) return;

      setTotal(data.total);
      setDoctors((prev) => (reset ? data.results : [...prev, ...data.results]));
      setPage(targetPage);
    } catch (e: any) {
      if (myId !== requestIdRef.current) return;
      setError(e.message ?? "Could not load doctors");
    } finally {
      if (myId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function loadMore() {
    if (loadingMore || doctors.length >= total) return;
    fetchDoctors(page + 1);
  }

  function selectDoctor(doc: DoctorProfile) {
    router.push({
      pathname: "/(patient)/book-appointment",
      params: {
        doctor_profile_id: doc._id,
        doctor_name: doctorName(doc),
        specialty: doc.specialty,
        report_id: report_id ?? "",
        session_id: session_id ?? "",
      },
    } as any);
  }

  const panelCount = extraFilterCount + (genderFilter ? 1 : 0);
  const filtersActive = showMoreFilters || panelCount > 0;

  function resetFilters() {
    setGenderFilter("");
    setMinExperience("");
    setAvailability("");
    setMinRating("");
    setFeePreset("");
    setFeeMin("");
    setFeeMax("");
    setSort("experience");
  }

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {specialty ? (
        <View style={s.recommend}>
          <Ionicons name="medkit-outline" size={20} color={color.navy} />
          <Text style={[t.body, { flex: 1, color: color.inkSoft }]}>
            Your report suggests seeing a <Text style={{ fontFamily: font.semibold, color: color.navy }}>{specialty}</Text> specialist.
          </Text>
          {search === specialty ? (
            <Button compact variant="ghost" label="Show all" onPress={() => setSearch("")} />
          ) : null}
        </View>
      ) : null}

      <SearchField
        icon="search"
        value={search}
        onChangeText={setSearch}
        placeholder="Doctor, specialty or hospital"
        label="Search doctors"
      />
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <SearchField icon="location-outline" value={cityFilter} onChangeText={setCityFilter} placeholder="City" label="Filter by city" />
        </View>
        <Pressable
          style={[s.filterBtn, filtersActive && s.filterBtnOn]}
          onPress={() => setShowMoreFilters((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={panelCount ? `Filters, ${panelCount} active` : "Filters"}
          accessibilityState={{ expanded: showMoreFilters }}
        >
          <Ionicons name="options-outline" size={20} color={filtersActive ? color.onPrimary : color.navy} />
          <Text style={[t.bodyStrong, { color: filtersActive ? color.onPrimary : color.navy }]}>Filters</Text>
          {panelCount > 0 && (
            <View style={s.countBadge}>
              <Text style={s.countText}>{panelCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {showMoreFilters && (
        <PanelShell onReset={resetFilters}>
          <Group icon="person-outline" title="Doctor's gender">
            <PillRow
              options={[{ value: "", label: "Any" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }] as Option<"" | "male" | "female">[]}
              value={genderFilter}
              onChange={setGenderFilter}
            />
          </Group>
          <Group icon="calendar-outline" title="Availability">
            <PillRow options={AVAILABILITY_OPTIONS} value={availability} onChange={setAvailability} />
          </Group>
          <Group icon="ribbon-outline" title="Experience">
            <PillRow options={EXPERIENCE_OPTIONS} value={minExperience} onChange={setMinExperience} />
          </Group>
          <Group icon="star-outline" title="Rating">
            <PillRow options={RATING_OPTIONS} value={minRating} onChange={setMinRating} />
          </Group>
          <Group
            icon="cash-outline"
            title="Fee"
            below={
              <>
                {feePreset === "custom" && (
                  <View style={s.feeRow}>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={t.label}>Minimum (Rs)</Text>
                      <TextInput
                        style={s.feeInput}
                        value={feeMin}
                        onChangeText={(v) => setFeeMin(cleanFee(v))}
                        placeholder="0"
                        placeholderTextColor={color.faint}
                        keyboardType="number-pad"
                        accessibilityLabel="Minimum fee in rupees"
                      />
                    </View>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={t.label}>Maximum (Rs)</Text>
                      <TextInput
                        style={s.feeInput}
                        value={feeMax}
                        onChangeText={(v) => setFeeMax(cleanFee(v))}
                        placeholder="Any"
                        placeholderTextColor={color.faint}
                        keyboardType="number-pad"
                        accessibilityLabel="Maximum fee in rupees"
                      />
                    </View>
                  </View>
                )}
                {feeProblem ? <Text style={[t.caption, { color: color.dangerText }]}>{feeProblem}</Text> : null}
              </>
            }
          >
            <PillRow options={FEE_OPTIONS} value={feePreset} onChange={setFeePreset} />
          </Group>
          <Group icon="swap-vertical" title="Sort by">
            <PillRow options={SORT_OPTIONS} value={sort} onChange={setSort} />
          </Group>
        </PanelShell>
      )}

      {!loading && !error && (
        <Text style={t.label} accessibilityLiveRegion="polite">
          {total} doctor{total !== 1 ? "s" : ""} found
        </Text>
      )}
    </View>
  );

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={s.column}>
        <ScreenHeader title="Find a doctor" onBack={() => router.back()} />
      </View>

      <FlatList
        data={loading || error ? [] : doctors}
        keyExtractor={(d) => d._id}
        extraData={{ showMoreFilters, genderFilter, minExperience, availability, minRating, feePreset, feeMin, feeMax, sort, search, cityFilter, total, loading, error }}
        ListHeaderComponent={header}
        renderItem={({ item }) => <DoctorCard doc={item} onPress={() => selectDoctor(item)} />}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={color.primary} size="large" style={{ marginTop: space.xxl }} accessibilityLabel="Loading doctors" />
          ) : error ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn't load doctors"
              message={error}
              action={<Button label="Try again" icon="refresh" variant="secondary" onPress={() => fetchDoctors(1, true)} />}
            />
          ) : (
            <EmptyState
              icon="search-outline"
              title="No doctors match"
              message="Try a different search, or remove some filters."
              action={panelCount > 0 || search || cityFilter ? (
                <Button
                  label="Clear search and filters"
                  variant="secondary"
                  onPress={() => {
                    resetFilters();
                    setSearch("");
                    setCityFilter("");
                  }}
                />
              ) : undefined}
            />
          )
        }
        contentContainerStyle={[s.list, { paddingBottom: insets.bottom + space.xxl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onEndReached={loadMore}
        onEndReachedThreshold={0.3}
        initialNumToRender={8}
        windowSize={7}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={color.primary} style={{ marginVertical: space.lg }} /> : null}
      />
    </View>
  );
}

function SearchField({
  icon,
  value,
  onChangeText,
  placeholder,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <View style={s.search}>
      <Ionicons name={icon} size={20} color={color.faint} />
      <TextInput
        style={s.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={color.faint}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel={label}
      />
      {value ? (
        <Pressable onPress={() => onChangeText("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Clear ${label.toLowerCase()}`}>
          <Ionicons name="close-circle" size={20} color={color.faint} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  list: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter },

  recommend: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryLine,
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  searchInput: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 10 },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  filterBtnOn: { backgroundColor: color.navy, borderColor: color.navy },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontFamily: font.bold, fontSize: 13, color: color.navy },
  feeRow: { flexDirection: "row", gap: space.md },
  feeInput: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
  },

  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.md,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  avatarEmpty: { backgroundColor: color.primaryTint, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: font.bold, fontSize: 20, color: color.navy },
  facts: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: color.line,
    paddingVertical: space.sm,
  },
  fact: { flex: 1, gap: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
