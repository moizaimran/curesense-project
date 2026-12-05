import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { friendlyScanError } from "@/utils/scanError";
import { Button, EmptyState, ScreenHeader } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, type as t } from "@/constants/theme";
import PdfButton from "@/components/PdfButton";
import ShareScanButton from "@/components/ShareScanButton";


// ── Types ──────────────────────────────────────────────────────────────────────

interface MedNote {
  drug: string;
  note: string;
}
interface EmergencyWarning {
  triggered: boolean;
  message: string;
}

interface Diagnosis {
  disease: string;
  icdCode?: string;
  plausibility: "likely" | "possible";
  patientNote: string;
}

interface SessionScan {
  _id: string;
  status: "processing" | "complete" | "error" | "unavailable";
  upload_type: "pdf" | "xray" | "ct_mri";
  original_filename: string;
  analysis_result: {
    summary?: string;
    findings?: string[];
    impression?: string;
    flagged_abnormal?: boolean;
  } | null;
  clinical_correlation: string | null;
  error_message: string;
  created_at: string;
}

interface ReportData {
  _id: string;
  session_id?: string;
  emergency_warning?: EmergencyWarning;
  patient_summary: {
    patientComplaintSummary: string;
    referralSpecialty: string;
    selfCareGuidance?: { point: string }[];
    researchSummary?: string;
    medicationNotes: MedNote[];
  };
  // Patient view from the backend: likely/possible conditions only, no clinical fields
  interpreted_diagnoses: Diagnosis[];
  session_scans?: SessionScan[];
}

interface SessionData {
  session_name: string;
  started_at: string;
  completed_at: string | null;
  status: string;
  turn_count: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function scanStatusLabel(status: SessionScan["status"]) {
  if (status === "complete")   return "Ready";
  if (status === "processing") return "Analysing…";
  if (status === "error")      return "Failed";
  return "Unavailable";
}

function scanStatusColor(status: SessionScan["status"]) {
  if (status === "complete")   return color.success;
  if (status === "processing") return color.warning;
  return color.danger;
}

function scanStatusText(status: SessionScan["status"]) {
  if (status === "complete")   return color.successText;
  if (status === "processing") return color.warningText;
  return color.dangerText;
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function ReportSheetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session_id } = useLocalSearchParams<{ session_id: string }>();

  const [report, setReport] = useState<ReportData | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (session_id) fetchData();
  }, [session_id]);

  // Poll every 8 s while any scan is still processing
  useEffect(() => {
    const hasProcessing = (report?.session_scans ?? []).some(
      (sc) => sc.status === "processing"
    );
    if (hasProcessing) {
      pollTimerRef.current = setTimeout(() => fetchData(), 8_000);
    }
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [report?.session_scans]);

  async function onRefresh() {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }

  async function uploadScan() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["image/jpeg", "image/png", "application/pdf"],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;

      const asset = picked.assets[0];
      const mimeType = asset.mimeType ?? "application/octet-stream";
      const uploadType = mimeType === "application/pdf" ? "pdf" : "xray";

      setUploading(true);

      // Read file as base64
      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/images/upload-for-session`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          file_base64: base64,
          upload_type: uploadType,
          session_id: report!.session_id ?? session_id,
          mime_type: mimeType,
          original_filename: asset.name ?? "scan",
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).error ?? "Upload failed");
      }

      // Refresh report to show the new scan (status: processing)
      await fetchData();
    } catch (e: any) {
      Alert.alert("Upload failed", e.message ?? "Please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function fetchData() {
    try {
      const token = await Storage.getAuthToken();
      const headers = { Authorization: `Bearer ${token}` };
      const [repRes, sessRes] = await Promise.all([
        fetch(`${API_URL}/api/reports/session/${session_id}`, { headers }),
        fetch(`${API_URL}/api/sessions/${session_id}`, { headers }),
      ]);
      if (!repRes.ok) throw new Error("Could not load report");
      if (!sessRes.ok) throw new Error("Could not load session");
      const [rep, sess] = await Promise.all([repRes.json(), sessRes.json()]);
      setReport(rep);
      setSession(sess);
    } catch (e: any) {
      setError(e.message ?? "Failed to load report");
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <View style={s.center}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" accessibilityLabel="Loading report" />
      </View>
    );
  }

  if (error || !report || !session) {
    return (
      <View style={s.center}>
        <StatusBar style="dark" />
        <EmptyState
          icon="document-text-outline"
          title="Couldn't open this report"
          message={error || "The report isn't available right now. Pull down on Reports to refresh, then try again."}
          action={<Button label="Go back" variant="secondary" onPress={() => router.back()} />}
        />
      </View>
    );
  }

  const ps = report.patient_summary;
  const diagnoses = (report.interpreted_diagnoses ?? []).slice(0, 3);
  const careItems = ps.selfCareGuidance?.map((g) => g.point).filter(Boolean) ?? [];
  const medicineItems = (ps.medicationNotes ?? []).map((m) => `${m.drug}: ${m.note}`).filter(Boolean);
  const sessionName = session.session_name || "Consultation report";
  const scans = report.session_scans ?? [];

  function bookDoctor() {
    router.push({
      pathname: "/(patient)/find-doctor",
      params: {
        report_id: report?._id ?? "",
        specialty: ps.referralSpecialty ?? "",
        session_id: session_id ?? "",
      },
    } as any);
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={s.column}>
        <ScreenHeader
          title={sessionName}
          subtitle={fmtDate(session.completed_at ?? session.started_at)}
          onBack={() => router.back()}
        />
      </View>

      <ScrollView
        contentContainerStyle={[s.container, { paddingBottom: insets.bottom + space.xxl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.primary} colors={[color.primary]} />}
      >
        {/* Safety first */}
        {report.emergency_warning?.triggered ? (
          <View style={s.emergency} accessibilityRole="alert">
            <Ionicons name="warning" size={24} color={color.onPrimary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[t.heading, { color: color.onPrimary }]}>Get medical help now</Text>
              <Text style={[t.body, { color: color.onPrimary }]}>{report.emergency_warning.message}</Text>
            </View>
          </View>
        ) : (
          <View style={s.safe}>
            <Ionicons name="checkmark-circle" size={20} color={color.success} />
            <Text style={[t.body, { flex: 1, color: color.successText }]}>
              No emergency warning signs were found in your answers.
            </Text>
          </View>
        )}

        {/* Next step: see a doctor */}
        <View style={s.next}>
          <Text style={[t.label, { color: color.onPrimary, opacity: 0.85 }]}>
            {ps.referralSpecialty ? "Recommended specialist" : "Recommended next step"}
          </Text>
          <Text style={[t.title, { color: color.onPrimary }]}>{ps.referralSpecialty || "See a doctor"}</Text>
          <Text style={[t.body, { color: color.onPrimary, opacity: 0.9 }]}>
            Your doctor will get this report when you book.
          </Text>
          <Pressable
            style={({ pressed }) => [s.nextBtn, pressed && { backgroundColor: color.primarySoft }]}
            onPress={bookDoctor}
            accessibilityRole="button"
          >
            <Ionicons name="calendar-outline" size={20} color={color.navy} />
            <Text style={[t.bodyStrong, { color: color.navy }]}>Book an appointment</Text>
          </Pressable>
        </View>

        <Section title="Your summary">
          <Text style={t.body}>
            {ps.patientComplaintSummary?.trim() || "Your summary isn't available for this consultation."}
          </Text>
        </Section>

        <Section title="Possible conditions" note="Ranked from most to least likely. Only a doctor can diagnose you.">
          {diagnoses.length > 0 ? (
            diagnoses.map((d, i) => {
              const likely = d.plausibility === "likely";
              return (
                <View key={i} style={[s.diag, i > 0 && s.divider]}>
                  <View style={s.diagHead}>
                    <View style={s.rank}>
                      <Text style={s.rankText}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={t.heading}>{d.disease}</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <View style={[s.dot, { backgroundColor: likely ? color.warning : color.disabled }]} />
                        <Text style={[t.label, { color: likely ? color.warningText : color.muted }]}>
                          {d.plausibility.charAt(0).toUpperCase() + d.plausibility.slice(1)}
                        </Text>
                        {!!d.icdCode?.trim() && <Text style={t.caption}>ICD-10 {d.icdCode.trim()}</Text>}
                      </View>
                    </View>
                  </View>
                  <Text style={[t.body, { color: color.inkSoft }]}>
                    {d.patientNote?.trim() || "No description is available for this condition."}
                  </Text>
                </View>
              );
            })
          ) : (
            <Text style={[t.body, { color: color.muted }]}>No likely conditions were found from your answers.</Text>
          )}
        </Section>

        <Section title="What the research says">
          <Text style={t.body}>
            {ps.researchSummary?.trim() || "We couldn't find reference material that matches your symptoms."}
          </Text>
        </Section>

        {careItems.length > 0 && (
          <Section title="Looking after yourself">
            {careItems.map((item, i) => <Bullet key={i} text={item} />)}
          </Section>
        )}

        {medicineItems.length > 0 && (
          <Section title="About your medicines" note="Don't stop or change a medicine without asking your doctor.">
            {medicineItems.map((item, i) => <Bullet key={i} text={item} />)}
          </Section>
        )}

        {/* Scans linked to this consultation */}
        <Section
          bare={scans.length === 0}
          title="Scans and test results (optional)"
          note="Add an X-ray, CT or MRI, or a PDF report. We'll read it alongside your answers."
        >
          {scans.map((scan, i) => (
            <View key={scan._id} style={[s.scan, i > 0 && s.divider]}>
              <View style={s.scanHead}>
                <View style={s.scanIcon}>
                  <Ionicons name={scan.upload_type === "pdf" ? "document-text-outline" : "scan-outline"} size={20} color={color.navy} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={t.bodyStrong} numberOfLines={1}>
                    {scan.original_filename || (scan.upload_type === "pdf" ? "Document" : "Scan")}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={[s.dot, { backgroundColor: scanStatusColor(scan.status) }]} />
                    <Text style={[t.label, { color: scanStatusText(scan.status) }]}>{scanStatusLabel(scan.status)}</Text>
                    {scan.created_at ? (
                      <Text style={t.caption}>
                        {new Date(scan.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>

              {scan.status === "complete" && scan.analysis_result?.summary ? (
                <View style={{ gap: space.xs }}>
                  <Text style={t.body}>{scan.analysis_result.summary}</Text>
                  {(scan.analysis_result.findings ?? []).map((f, j) => <Bullet key={j} text={f} />)}
                </View>
              ) : null}

              {scan.clinical_correlation ? (
                <View style={s.correlation}>
                  <Text style={[t.label, { color: color.navy }]}>How it fits your symptoms</Text>
                  <Text style={t.body}>{scan.clinical_correlation}</Text>
                </View>
              ) : scan.status === "complete" ? (
                <Text style={t.caption}>We're still comparing this scan with your symptoms.</Text>
              ) : null}

              {(scan.status === "error" || scan.status === "unavailable") && scan.error_message ? (
                <Text style={[t.body, { color: color.dangerText }]}>{friendlyScanError(scan.error_message)}</Text>
              ) : null}

              {scan.status === "complete" && (
                <View>
                  <PdfButton path={`/api/images/${scan._id}/pdf`} label="Scan report (PDF)" />
                  <ShareScanButton imageId={scan._id} label={scan.original_filename} />
                </View>
              )}
            </View>
          ))}
          <Button
            label={uploading ? "Uploading…" : scans.length ? "Add another scan" : "Add a scan or report"}
            icon="cloud-upload-outline"
            variant="secondary"
            onPress={uploadScan}
            loading={uploading}
          />
        </Section>

        {/* Other actions */}
        <PdfButton path={`/api/reports/${report._id}/pdf`} label="Download this report (PDF)" />
        <View style={[s.links, { marginTop: -space.md }]}>
          <LinkRow
            icon="chatbubbles-outline"
            label="Read the full conversation"
            onPress={() => router.push({ pathname: "/transcript", params: { session_id } } as any)}
          />
          <LinkRow
            icon="bookmark-outline"
            label="Keep this report without booking"
            hint="It stays in Reports. You can book later."
            onPress={() => router.navigate("/(patient)/(tabs)/reports" as any)}
            last
          />
        </View>

        <Text style={[t.caption, { textAlign: "center" }]}>
          This report was written by AI to help you prepare for your appointment. It is not a medical diagnosis.
        </Text>
      </ScrollView>
    </View>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────────

function Section({ title, note, bare, children }: { title: string; note?: string; bare?: boolean; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={[t.heading, { color: color.navy }]} accessibilityRole="header">{title}</Text>
      {!!note && <Text style={t.caption}>{note}</Text>}
      <View style={bare ? { gap: space.md } : s.card}>{children}</View>
    </View>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={s.bullet}>
      <View style={s.bulletDot} />
      <Text style={[t.body, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

function LinkRow({
  icon,
  label,
  hint,
  onPress,
  last,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  hint?: string;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.link, last && s.divider, pressed && { backgroundColor: color.primarySoft }]}
      accessibilityRole="button"
      accessibilityHint={hint}
    >
      <Ionicons name={icon} size={20} color={color.primary} />
      <View style={{ flex: 1 }}>
        <Text style={[t.bodyStrong, { color: color.primary }]}>{label}</Text>
        {!!hint && <Text style={t.caption}>{hint}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={color.disabled} />
    </Pressable>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg, padding: space.xl },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  container: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter, gap: space.xl },

  emergency: { flexDirection: "row", gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: color.danger },
  safe: {
    flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.md,
    backgroundColor: color.successSoft,
  },

  next: { backgroundColor: color.navy, borderRadius: radius.lg, padding: space.lg, gap: space.xs },
  nextBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, marginTop: space.md,
    minHeight: 50, borderRadius: radius.md, backgroundColor: color.surface,
  },

  card: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md },
  divider: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },

  diag: { gap: space.sm },
  diagHead: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  rank: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.navy, alignItems: "center", justifyContent: "center", marginTop: 1 },
  rankText: { fontFamily: font.bold, fontSize: 14, color: color.onPrimary },
  dot: { width: 8, height: 8, borderRadius: 4 },

  bullet: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  bulletDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.navy, marginTop: 8 },

  scan: { gap: space.sm },
  scanHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  scanIcon: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: color.surfaceAlt, alignItems: "center", justifyContent: "center" },
  correlation: { gap: 2, padding: space.md, borderRadius: radius.md, backgroundColor: color.primarySoft },

  links: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.lg },
  link: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingVertical: space.sm },
});
