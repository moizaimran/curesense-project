// =============================================================================
// Mobile/app/(patient)/(tabs)/scan.tsx — Medical Scan & Document Analysis tab
//
// Standalone feature — completely decoupled from the interview pipeline.
// Supports: PDF/report (→ GPT), X-ray (→ MedGemma), CT/MRI (→ MedGemma).
//
// Required packages (run once from Mobile/ directory):
//   npx expo install expo-document-picker expo-file-system
// =============================================================================

import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Button, EmptyState, Notice } from "@/components/ui";
import { color, font, layout, radius, shadow, space, type as t } from "@/constants/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { friendlyScanError } from "@/utils/scanError";
import { API_URL } from "@/constants/api";
import PdfButton from "@/components/PdfButton";
import ShareScanButton from "@/components/ShareScanButton";
import FilterChips from "@/components/reports/FilterChips";
import NoResults from "@/components/reports/NoResults";
import ReportSearchBar from "@/components/reports/ReportSearchBar";
import StatusTabs from "@/components/reports/StatusTabs";
import ScanFilterPanel from "@/components/scans/ScanFilterPanel";
import { confirmAction, notify } from "@/utils/confirm";
import {
  applyScanFilters,
  byType,
  DEFAULT_SCAN_FILTERS,
  SCAN_TABS,
  scanChips,
  ScanFilters,
  ScanType,
} from "@/utils/scanFilters";

// ── Types ──────────────────────────────────────────────────────────────────────

type UploadType = "pdf" | "xray" | "ct_mri";
type UploadStatus = "processing" | "complete" | "error" | "unavailable";

interface AnalysisResult {
  summary?: string;
  findings?: string[];
  flagged_abnormal?: boolean;
  impression?: string;
  disclaimer?: string;
}

interface ImageUpload {
  id: string;
  status: UploadStatus;
  upload_type: UploadType;
  original_filename: string;
  model_used: string;
  analysis_result: AnalysisResult | null;
  flagged_abnormal: boolean;
  error_message: string;
  created_at: string;
}

// ── Upload option config ───────────────────────────────────────────────────────

const UPLOAD_OPTIONS: {
  type: UploadType;
  label: string;
  sublabel: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  mimeTypes: string[];
  accept: string;
}[] = [
  {
    type: "pdf",
    label: "PDF / Report",
    sublabel: "Lab results, discharge notes or letters",
    icon: "document-text-outline",
    mimeTypes: ["application/pdf"],
    accept: "application/pdf",
  },
  {
    type: "xray",
    label: "X-ray",
    sublabel: "One image as JPEG, PNG or DICOM, up to 40 MB",
    icon: "scan-outline",
    mimeTypes: ["image/jpeg", "image/png", "application/dicom"],
    accept: "image/*",
  },
  {
    type: "ct_mri",
    label: "CT / MRI",
    sublabel: "Zip the scan folder into one .zip, up to 150 MB",
    icon: "body-outline",
    mimeTypes: [
      "application/zip",
      "application/x-zip-compressed",
      "image/jpeg",
      "image/png",
      "application/dicom",
    ],
    accept: "application/zip,.zip,image/*,.dcm",
  },
];

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Scans are fetched newest first, this many at a time (GET /api/images?limit&before)
const SCAN_PAGE = 20;

function typeLabel(t: UploadType) {
  return { pdf: "PDF Report", xray: "X-ray", ct_mri: "CT / MRI" }[t];
}

function typeIcon(
  t: UploadType,
): React.ComponentProps<typeof Ionicons>["name"] {
  return {
    pdf: "document-text-outline",
    xray: "scan-outline",
    ct_mri: "body-outline",
  }[t] as any;
}

// Upload kinds share one colour; the icon and name tell them apart.
const SCAN_STATUS: Record<UploadStatus, { label: string; fg: string; dot: string }> = {
  processing: { label: "Analysing", fg: color.warningText, dot: color.warning },
  complete: { label: "Ready", fg: color.successText, dot: color.success },
  error: { label: "Analysis failed", fg: color.dangerText, dot: color.danger },
  unavailable: { label: "Unavailable", fg: color.muted, dot: color.disabled },
};

async function authHeaders() {
  const token = await Storage.getAuthToken();
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function ScanScreen() {
  const insets = useSafeAreaInsets();

  const [items, setItems] = useState<ImageUpload[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState<UploadType | null>(null);
  const [selected, setSelected] = useState<ImageUpload | null>(null);
  const [listError, setListError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [retrying, setRetrying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // History search + filters
  const [filters, setFilters] = useState<ScanFilters>(DEFAULT_SCAN_FILTERS);
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const setF = useCallback((patch: Partial<ScanFilters>) => setFilters((f) => ({ ...f, ...patch })), []);
  useEffect(() => {
    const t = setTimeout(() => setF({ q: search }), 250);
    return () => clearTimeout(t);
  }, [search, setF]);
  function resetFilters() {
    setSearch("");
    setFilters(DEFAULT_SCAN_FILTERS);
  }

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    loadHistory();
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  // ── Poll any "processing" items every 4s ───────────────────────────────────
  useEffect(() => {
    if (pollingRef.current) clearInterval(pollingRef.current);

    const hasPending = items.some((i) => i.status === "processing");
    if (!hasPending) return;

    pollingRef.current = setInterval(async () => {
      const pending = items.filter((i) => i.status === "processing");
      if (pending.length === 0) {
        clearInterval(pollingRef.current!);
        return;
      }
      const headers = await authHeaders();
      const updated = await Promise.all(
        pending.map(async (item) => {
          try {
            const res = await fetch(`${API_URL}/api/images/${item.id}`, {
              headers,
            });
            if (res.ok) return (await res.json()) as ImageUpload;
          } catch {}
          return null;
        }),
      );
      setItems((prev) =>
        prev.map((item) => {
          const fresh = updated.find((u) => u && u.id === item.id);
          return fresh ?? item;
        }),
      );
    }, 4000);

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, [items]);

  async function loadHistory(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setListError("");
    try {
      const headers = await authHeaders();
      const res = await fetch(`${API_URL}/api/images?limit=${SCAN_PAGE}`, { headers });
      if (!res.ok) throw new Error("Failed to load history");
      const page: ImageUpload[] = await res.json();
      setItems(page);
      setHasMore(page.length === SCAN_PAGE);
    } catch (e: any) {
      setListError(e.message ?? "Could not load history");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Next page of older scans, when the list is scrolled near the end
  async function loadMore() {
    if (!hasMore || loadingMore || loading || refreshing || items.length === 0) return;
    setLoadingMore(true);
    try {
      const headers = await authHeaders();
      const last = items[items.length - 1];
      const res = await fetch(`${API_URL}/api/images?limit=${SCAN_PAGE}&before=${last.id}`, { headers });
      if (!res.ok) throw new Error("Failed to load more");
      const page: ImageUpload[] = await res.json();
      setItems((prev) => [...prev, ...page.filter((p) => !prev.some((i) => i.id === p.id))]);
      setHasMore(page.length === SCAN_PAGE);
    } catch {
      // keep what's loaded; scrolling again retries
    } finally {
      setLoadingMore(false);
    }
  }

  // ── Soft delete ────────────────────────────────────────────────────────────
  async function handleDelete(item: ImageUpload) {
    const ok = await confirmAction(
      "Remove scan?",
      "This will remove it from your history. The record is kept securely for your doctor.",
      "Remove",
    );
    if (!ok) return;

    setDeleting(item.id);
    // Optimistic update — remove from UI immediately
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    if (selected?.id === item.id) setSelected(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`${API_URL}/api/images/${item.id}/delete`, {
        method: "PATCH",
        headers,
      });
      if (!res.ok) throw new Error("Delete failed");
    } catch {
      // Rollback on failure
      setItems((prev) => [item, ...prev].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      ));
      notify("Error", "Could not remove the scan. Please try again.");
    } finally {
      setDeleting(null);
    }
  }

  const filtered = applyScanFilters(items, filters);
  const visibleItems = byType(filtered, filters.type);
  const typeCounts = Object.fromEntries(SCAN_TABS.map((t) => [t.key, byType(filtered, t.key).length])) as Record<ScanType, number>;
  const chips = scanChips(filters);
  const filtering = filters.type !== "all" || chips.length > 0 || !!filters.q.trim();

  // ── Retry a failed analysis ────────────────────────────────────────────────
  async function handleRetry(item: ImageUpload) {
    setRetrying(item.id);
    try {
      const headers = await authHeaders();
      const res = await fetch(`${API_URL}/api/images/${item.id}/retry`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Retry failed");
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: "processing", error_message: "" } : i)),
      );
    } catch (e: any) {
      notify("Retry failed", e.message ?? "Could not retry. Please upload the file again.");
    } finally {
      setRetrying(null);
    }
  }

  // ── File pick → upload ─────────────────────────────────────────────────────
  async function handleUpload(opt: (typeof UPLOAD_OPTIONS)[number]) {
    setUploadError("");
    setUploading(opt.type);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: opt.mimeTypes,
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (picked.canceled || !picked.assets?.length) {
        setUploading(null);
        return;
      }

      const asset = picked.assets[0];
      const MAX_BYTES =
        opt.type === "ct_mri" ? 150 * 1024 * 1024 : 40 * 1024 * 1024;
      if (asset.size && asset.size > MAX_BYTES) {
        notify(
          "File too large",
          opt.type === "ct_mri"
            ? "Please upload a ZIP under 150 MB. Tip: include only the key slices (50–150 DICOM files)."
            : "Please select a file under 40 MB.",
        );
        setUploading(null);
        return;
      }

      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      const headers = await authHeaders();
      const body = JSON.stringify({
        file_base64: base64,
        upload_type: opt.type,
        original_filename: asset.name ?? "upload",
        mime_type: asset.mimeType ?? opt.mimeTypes[0],
      });

      // fetch() timeout is enforced by the JS layer only; for large CT/MRI ZIPs
      // the native iOS networking layer times out first. XMLHttpRequest.timeout
      // propagates to the native layer and prevents that.
      const uploadTimeout = opt.type === "ct_mri" ? 300_000 : 90_000;
      // POST /api/images answers { id, status }
      const serverJson = await new Promise<{ id: string; status: UploadStatus }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.timeout = uploadTimeout;
        xhr.open("POST", `${API_URL}/api/images`);
        Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v as string));
        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try { parsed = JSON.parse(xhr.responseText); } catch {}
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed as { id: string; status: UploadStatus });
          } else {
            reject(new Error((parsed as any).error ?? "Upload failed"));
          }
        };
        xhr.onerror = () => reject(new Error("Network error — check your connection"));
        xhr.ontimeout = () =>
          reject(new Error(
            opt.type === "ct_mri"
              ? "Upload timed out. Try a smaller ZIP (under 50 MB, ~50–100 DICOM slices)."
              : "Upload timed out.",
          ));
        xhr.send(body);
      });

      const newRecord: ImageUpload = {
        ...serverJson,
        upload_type: opt.type,
        original_filename: asset.name ?? "upload",
        model_used: "",
        analysis_result: null,
        flagged_abnormal: false,
        error_message: "",
        created_at: new Date().toISOString(),
      };

      setItems((prev) => [newRecord, ...prev.filter((i) => i.id !== newRecord.id)]);
    } catch (e: any) {
      setUploadError(e.message ?? "Could not upload the file. Please try again.");
    } finally {
      setUploading(null);
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={s.center}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" accessibilityLabel="Loading scans" />
      </View>
    );
  }

  const header = (
    <View>
      <Text style={t.display} accessibilityRole="header">Scans</Text>
      <Text style={[t.body, { color: color.muted, marginTop: space.xs }]}>
        Upload a scan or medical document. You get a plain-language reading you can share with your doctor.
      </Text>

      <Text style={[s.sectionTitle, { marginTop: space.xl }]}>Upload</Text>
      <View style={s.sheet}>
        {UPLOAD_OPTIONS.map((opt, i) => {
          const busy = uploading === opt.type;
          const off = uploading !== null && !busy;
          return (
            <Pressable
              key={opt.type}
              onPress={() => handleUpload(opt)}
              disabled={uploading !== null}
              accessibilityRole="button"
              accessibilityLabel={`Upload ${opt.label}`}
              accessibilityHint={opt.sublabel}
              accessibilityState={{ disabled: uploading !== null, busy }}
              style={({ pressed }) => [
                s.uploadRow,
                i > 0 && s.rowDivider,
                pressed && { backgroundColor: color.primarySoft },
                off && { opacity: 0.45 },
              ]}
            >
              <View style={s.uploadIcon}>
                {busy ? (
                  <ActivityIndicator color={color.primary} size="small" />
                ) : (
                  <Ionicons name={opt.icon} size={22} color={color.primary} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={t.heading}>{opt.label}</Text>
                <Text style={[t.caption, { marginTop: 2 }]}>{busy ? "Uploading…" : opt.sublabel}</Text>
              </View>
              <Ionicons name="add-circle-outline" size={24} color={color.primary} />
            </Pressable>
          );
        })}
      </View>

      {uploadError ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <View style={s.uploadErrorBox}>
            <Ionicons name="alert-circle" size={20} color={color.dangerText} />
            <Text style={[t.body, { color: color.dangerText, flex: 1 }]}>{uploadError}</Text>
          </View>
          <Button
            label="Dismiss"
            variant="secondary"
            icon="close"
            onPress={() => setUploadError("")}
          />
        </View>
      ) : null}

      {listError ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <Notice tone="danger">{listError}</Notice>
          <Button label="Try again" variant="secondary" icon="refresh" onPress={() => loadHistory()} />
        </View>
      ) : null}

      {items.length > 0 && (
        <View style={{ marginTop: space.xxl }}>
          <Text style={s.sectionTitle}>History</Text>
          <ReportSearchBar
            value={search}
            onChangeText={setSearch}
            filtersOpen={filtersOpen}
            activeFilterCount={chips.length}
            onToggleFilters={() => setFiltersOpen((o) => !o)}
            placeholder="Search by file name"
            label="Search scans"
          />
          <View style={{ marginTop: space.md }}>
            <StatusTabs tabs={SCAN_TABS} value={filters.type} counts={typeCounts} onChange={(type) => setF({ type })} />
          </View>
          {filtersOpen && <ScanFilterPanel filters={filters} set={setF} onReset={resetFilters} />}
          <FilterChips chips={chips} onRemove={(c) => setF(c.reset)} onClearAll={resetFilters} />
          {filtering && (
            <Text style={[t.label, { marginTop: space.md }]} accessibilityLiveRegion="polite">
              {visibleItems.length} of {items.length} scan{items.length === 1 ? "" : "s"} match
            </Text>
          )}
          <View style={{ height: space.md }} />
        </View>
      )}
    </View>
  );

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      <FlatList
        testID="scan-history"
        data={items.length > 0 ? visibleItems : []}
        keyExtractor={(item) => item.id}
        extraData={{ uploading, filtersOpen, search, filters, listError, deleting, retrying, uploadError }}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <HistoryRow
            item={item}
            onPress={() => (item.status !== "processing" ? setSelected(item) : null)}
            onRetry={handleRetry}
            retrying={retrying === item.id}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        ListEmptyComponent={
          items.length > 0 ? (
            <NoResults onReset={resetFilters} noun="scans" />
          ) : !listError ? (
            <View style={{ marginTop: space.xl }}>
              <EmptyState
                icon="scan-outline"
                title="No scans yet"
                message="Choose one of the upload options above. Your results will appear here."
              />
            </View>
          ) : null
        }
        initialNumToRender={10}
        windowSize={7}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? (
            <View style={{ paddingVertical: space.lg }}>
              <ActivityIndicator color={color.primary} />
            </View>
          ) : null
        }
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space.xxl }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadHistory(true)} tintColor={color.primary} />
        }
      />

      {selected && (
        <ResultModal item={selected} onClose={() => setSelected(null)} onDelete={() => handleDelete(selected)} />
      )}
    </View>
  );
}

// ── History row ────────────────────────────────────────────────────────────────

function HistoryRow({
  item,
  onPress,
  onRetry,
  retrying,
}: {
  item: ImageUpload;
  onPress: () => void;
  onRetry: (item: ImageUpload) => void;
  retrying: boolean;
}) {
  const isProcessing = item.status === "processing";
  const st = SCAN_STATUS[item.status] ?? SCAN_STATUS.unavailable;
  const name = item.original_filename || typeLabel(item.upload_type);
  const abnormal = item.flagged_abnormal && (item.analysis_result?.findings?.length ?? 0) > 0;
  const failed = (item.status === "error" || item.status === "unavailable") && !!item.error_message;

  return (
    <View style={s.historyCard}>
      <Pressable
        onPress={onPress}
        disabled={isProcessing}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${typeLabel(item.upload_type)}, ${st.label}`}
        accessibilityHint={isProcessing ? undefined : "Opens the result"}
        style={({ pressed }) => [s.historyMain, pressed && { backgroundColor: color.primarySoft }]}
      >
        <View style={s.historyIcon}>
          {isProcessing ? (
            <ActivityIndicator color={color.primary} size="small" />
          ) : (
            <Ionicons name={typeIcon(item.upload_type)} size={20} color={color.navy} />
          )}
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={t.bodyStrong} numberOfLines={1}>{name}</Text>
          <Text style={t.caption}>
            {typeLabel(item.upload_type)}, {fmtDate(item.created_at)}
          </Text>
          <View style={s.statusRow}>
            <View style={[s.statusDot, { backgroundColor: st.dot }]} />
            <Text style={[t.label, { color: st.fg }]}>{st.label}</Text>
          </View>
          {abnormal && (
            <View style={s.flagRow}>
              <Ionicons name="warning" size={14} color={color.warning} />
              <Text style={[t.label, { color: color.warningText }]}>Something to discuss with your doctor</Text>
            </View>
          )}
          {failed ? (
            <Text style={[t.caption, { color: color.dangerText }]}>
              {friendlyScanError(item.error_message)}
            </Text>
          ) : null}
        </View>

        {!isProcessing && <Ionicons name="chevron-forward" size={18} color={color.disabled} />}
      </Pressable>

      {failed && (
        <Pressable
          onPress={() => onRetry(item)}
          disabled={retrying}
          accessibilityRole="button"
          accessibilityLabel="Retry analysis"
          style={({ pressed }) => [s.retryBtn, pressed && { opacity: 0.7 }]}
        >
          {retrying ? (
            <ActivityIndicator size="small" color={color.primary} />
          ) : (
            <>
              <Ionicons name="refresh" size={15} color={color.primary} />
              <Text style={[t.label, { color: color.primary }]}>Retry</Text>
            </>
          )}
        </Pressable>
      )}
    </View>
  );
}

// ── Result detail modal ────────────────────────────────────────────────────────

function ResultModal({
  item,
  onClose,
  onDelete,
}: {
  item: ImageUpload;
  onClose: () => void;
  onDelete: () => void;
}) {
  const r = item.analysis_result;
  const findings = r?.findings ?? [];
  const st = SCAN_STATUS[item.status] ?? SCAN_STATUS.unavailable;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <View style={s.modalBar}>
          <Text style={[t.heading, { flex: 1 }]} numberOfLines={1} accessibilityRole="header">
            Scan result
          </Text>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [s.closeBtn, pressed && { backgroundColor: color.surfaceAlt }]}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={color.navy} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={s.modalContent} showsVerticalScrollIndicator={false}>
          <View style={s.modalHead}>
            <View style={s.historyIcon}>
              <Ionicons name={typeIcon(item.upload_type)} size={22} color={color.navy} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={t.title} numberOfLines={2}>
                {item.original_filename || typeLabel(item.upload_type)}
              </Text>
              <Text style={[t.caption, { marginTop: 2 }]}>
                {typeLabel(item.upload_type)}, uploaded {fmtDate(item.created_at)}
              </Text>
              <View style={[s.statusRow, { marginTop: space.xs }]}>
                <View style={[s.statusDot, { backgroundColor: st.dot }]} />
                <Text style={[t.label, { color: st.fg }]}>{st.label}</Text>
              </View>
            </View>
          </View>

          {(item.status === "unavailable" || item.status === "error") && (
            <Notice tone="danger">{friendlyScanError(item.error_message)}</Notice>
          )}

          {r && (
            <>
              {r.flagged_abnormal && findings.length > 0 && (
                <View style={s.warnBox} accessibilityRole="alert">
                  <Ionicons name="warning" size={20} color={color.warning} />
                  <Text style={[t.bodyStrong, { color: color.warningText, flex: 1 }]}>
                    The analysis found something worth checking. Please show this result to your doctor.
                  </Text>
                </View>
              )}

              {r.summary ? (
                <ResultSection title="Summary">
                  <Text style={t.body}>{r.summary}</Text>
                </ResultSection>
              ) : null}

              {findings.length > 0 && (
                <ResultSection title="Findings">
                  {findings.map((f, i) => (
                    <BulletItem key={`finding-${i}-${f.slice(0, 20)}`} text={f} />
                  ))}
                </ResultSection>
              )}

              {r.impression ? (
                <ResultSection title="What it means">
                  <Text style={t.body}>{r.impression}</Text>
                </ResultSection>
              ) : null}

              {/* When analysis ran but returned no readable content */}
              {item.status === "complete" && !r.summary && findings.length === 0 && !r.impression && (
                <Notice tone="info">
                  {"The document was processed but no clinical content could be extracted. If this is a medical document, try re-uploading a clearer copy."}
                </Notice>
              )}

              {item.status === "complete" && (
                <View style={{ gap: space.sm }}>
                  <PdfButton path={`/api/images/${item.id}/pdf`} label="Download analysis (PDF)" />
                  <ShareScanButton imageId={item.id} label={item.original_filename} onBeforeNavigate={onClose} />
                </View>
              )}
            </>
          )}

          <View style={s.disclaimer}>
            <Ionicons name="shield-checkmark-outline" size={18} color={color.faint} />
            <Text style={[t.caption, { flex: 1 }]}>
              {r?.disclaimer ??
                "This AI analysis is for information only and is not medical advice. Please talk to a qualified healthcare professional."}
            </Text>
          </View>

          {item.model_used ? <Text style={t.caption}>Analysed with {item.model_used}</Text> : null}

          <Button label="Remove from history" variant="danger" icon="trash-outline" onPress={onDelete} />
        </ScrollView>
      </View>
    </Modal>
  );
}

function ResultSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.resultSection}>
      <Text style={[t.heading, { color: color.navy }]} accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

function BulletItem({ text }: { text: string }) {
  return (
    <View style={s.bulletRow}>
      <View style={s.bulletDot} />
      <Text style={[t.body, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
  content: {
    width: "100%",
    maxWidth: layout.maxWidth,
    alignSelf: "center",
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
  },
  sectionTitle: { ...t.label, fontFamily: font.bold, color: color.navy, fontSize: 15, marginBottom: space.sm },

  sheet: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    overflow: "hidden",
    ...shadow,
  },
  uploadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 72,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: color.line },
  uploadIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },

  historyCard: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    overflow: "hidden",
  },
  historyMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md },
  historyIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: color.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  flagRow: { flexDirection: "row", alignItems: "center", gap: 6 },

  modalBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: layout.gutter,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
    backgroundColor: color.surface,
  },
  closeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  modalContent: {
    width: "100%",
    maxWidth: layout.maxWidth,
    alignSelf: "center",
    padding: layout.gutter,
    paddingBottom: space.xxl * 2,
    gap: space.lg,
  },
  modalHead: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  warnBox: {
    flexDirection: "row",
    gap: space.md,
    alignItems: "flex-start",
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.warningSoft,
    borderWidth: 1,
    borderColor: color.warning,
  },
  resultSection: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.sm,
  },
  bulletRow: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  bulletDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.navy, marginTop: 8 },
  disclaimer: {
    flexDirection: "row",
    gap: space.sm,
    alignItems: "flex-start",
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.surfaceAlt,
  },
  uploadErrorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.danger,
  },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.primarySoft,
    minHeight: 36,
    justifyContent: "center",
  },
});
