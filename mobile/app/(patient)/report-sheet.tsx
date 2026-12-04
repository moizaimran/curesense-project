import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "@/constants/api";
import PdfButton from "@/components/PdfButton";
import ShareScanButton from "@/components/ShareScanButton";

const { height: SCREEN_H } = Dimensions.get("window");
const DOT_CLAMP_TOP = 130;
const DOT_CLAMP_BOTTOM = 130;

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
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function scanStatusLabel(status: SessionScan["status"]) {
  if (status === "complete")   return "Analyzed";
  if (status === "processing") return "Analyzing…";
  if (status === "error")      return "Failed";
  return "Unavailable";
}

function scanStatusColor(status: SessionScan["status"]) {
  if (status === "complete")   return "#34D399";
  if (status === "processing") return "#FBBF24";
  return "#F87171";
}

function scanStatusBg(status: SessionScan["status"]) {
  if (status === "complete")   return "rgba(52,211,153,0.10)";
  if (status === "processing") return "rgba(251,191,36,0.10)";
  return "rgba(248,113,113,0.10)";
}

function plausibilityColor(p: string) {
  if (p === "likely") return "#22C55E";
  if (p === "possible") return "#FBBF24";
  return "#94A3B8";
}
function plausibilityBg(p: string) {
  if (p === "likely") return "rgba(34,197,94,0.12)";
  if (p === "possible") return "rgba(251,191,36,0.12)";
  return "rgba(148,163,184,0.10)";
}

// ── Modal Sheet ───────────────────────────────────────────────────────────────

function ModalSheet({
  visible,
  onClose,
  icon,
  title,
  color,
  items,
}: {
  visible: boolean;
  onClose: () => void;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  color: string;
  items: string[];
}) {
  const translateY = useRef(new Animated.Value(600)).current;
  const overlayAnim = useRef(new Animated.Value(0)).current;
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      translateY.setValue(600);
      overlayAnim.setValue(0);
      Animated.parallel([
        Animated.timing(overlayAnim, {
          toValue: 1,
          duration: 320,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          damping: 20,
          stiffness: 110,
          mass: 1,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(overlayAnim, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 600,
          duration: 260,
          useNativeDriver: true,
        }),
      ]).start(() => setRendered(false));
    }
  }, [visible]);

  if (!rendered) return null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Animated.View style={[m.overlayWrap, { opacity: overlayAnim }]}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          activeOpacity={1}
        />
        <Animated.View style={[m.sheet, { transform: [{ translateY }] }]}>
          <View style={m.handle} />
          <View style={m.sheetHeader}>
            <View style={[m.iconCircle, { backgroundColor: `${color}22` }]}>
              <Ionicons name={icon} size={20} color={color} />
            </View>
            <Text style={[m.sheetTitle, { color }]}>{title}</Text>
            <TouchableOpacity
              onPress={onClose}
              style={m.closeBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons
                name="close-circle"
                size={22}
                color="rgba(255,255,255,0.30)"
              />
            </TouchableOpacity>
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{ maxHeight: 400 }}
          >
            {items.length > 0 ? (
              items.map((item, i) => (
                <View key={i} style={m.sheetItem}>
                  <View style={[m.bullet, { backgroundColor: color }]} />
                  <Text style={m.sheetText}>{item}</Text>
                </View>
              ))
            ) : (
              <View style={m.emptyWrap}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={32}
                  color="rgba(255,255,255,0.18)"
                />
                <Text style={m.emptyText}>
                  Nothing recorded for this session.
                </Text>
              </View>
            )}
            <View style={{ height: 8 }} />
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

// ── Floating Dot (iOS AssistiveTouch style) ───────────────────────────────────

function FloatingDot({
  apptItems,
  flagItems,
  onOpen,
}: {
  apptItems: string[];
  flagItems: string[];
  onOpen: (type: "appointment" | "flags") => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const menuOpenRef = useRef(false);
  const menuAnim = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;

  // Pulse the handle until the patient opens the menu for the first time
  useEffect(() => {
    if (seen) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [seen, pulse]);
  const posY = useRef(new Animated.Value(SCREEN_H * 0.42)).current;
  const posOffset = useRef(SCREEN_H * 0.42);
  const dragDelta = useRef(0);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dy) > 4,
      onPanResponderGrant: () => {
        dragDelta.current = 0;
        posY.setOffset(posOffset.current);
        posY.setValue(0);
      },
      onPanResponderMove: (_, gs) => {
        dragDelta.current = Math.abs(gs.dy);
        posY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        const raw = posOffset.current + gs.dy;
        const clamped = Math.max(
          DOT_CLAMP_TOP,
          Math.min(SCREEN_H - DOT_CLAMP_BOTTOM, raw),
        );
        posOffset.current = clamped;
        posY.flattenOffset();
        Animated.spring(posY, {
          toValue: clamped,
          useNativeDriver: true,
          damping: 18,
          stiffness: 220,
        }).start();
        if (dragDelta.current < 8) {
          const opening = !menuOpenRef.current;
          menuOpenRef.current = opening;
          setMenuOpen(opening);
          if (opening) setSeen(true);
          Animated.spring(menuAnim, {
            toValue: opening ? 1 : 0,
            useNativeDriver: true,
            damping: 15,
            stiffness: 200,
          }).start();
        }
      },
    }),
  ).current;

  function selectOption(type: "appointment" | "flags") {
    menuOpenRef.current = false;
    setMenuOpen(false);
    Animated.timing(menuAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
    onOpen(type);
  }

  const menuOpacity = menuAnim;
  const menuScale = menuAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1],
  });
  const menuTransX = menuAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 0],
  });

  // hide dot only when both sections are completely absent
  if (apptItems.length === 0 && flagItems.length === 0) return null;

  return (
    <Animated.View
      style={[dot.wrap, { transform: [{ translateY: posY }] }]}
      {...panResponder.panHandlers}
    >
      {/* Popup card — appears to the left of the dot */}
      <Animated.View
        style={[
          dot.menu,
          {
            opacity: menuOpacity,
            transform: [{ scale: menuScale }, { translateX: menuTransX }],
          },
        ]}
        pointerEvents={menuOpen ? "auto" : "none"}
      >
        {/* Always show Guidelines */}
        <TouchableOpacity
          style={dot.menuItem}
          onPress={() => selectOption("appointment")}
          activeOpacity={0.8}
        >
          <Ionicons name="heart-outline" size={14} color="#22C55E" />
          <Text style={[dot.menuLabel, { color: "#22C55E" }]}>Guidelines ({apptItems.length})</Text>
        </TouchableOpacity>
        <View style={dot.menuDivider} />
        {/* Medication notes (plain-language, one per medicine) */}
        <TouchableOpacity
          style={dot.menuItem}
          onPress={() => selectOption("flags")}
          activeOpacity={0.8}
        >
          <Ionicons name="medkit-outline" size={14} color="#60A5FA" />
          <Text style={[dot.menuLabel, { color: "#60A5FA" }]}>Medicines ({flagItems.length})</Text>
        </TouchableOpacity>
      </Animated.View>

      {/* First-visit hint so the menu is not missed */}
      {!seen && !menuOpen && (
        <View style={dot.hint} pointerEvents="none">
          <Text style={dot.hintText}>Tips & medicines</Text>
        </View>
      )}

      {/* The pill handle (snapped to right edge) */}
      <Animated.View style={[dot.pill, menuOpen && dot.pillOpen, { transform: [{ scale: seen ? 1 : pulse }] }]}>
        <View style={dot.line} />
        <View style={dot.line} />
        <View style={dot.line} />
        <View style={dot.badge} pointerEvents="none">
          <Text style={dot.badgeText}>{apptItems.length + flagItems.length}</Text>
        </View>
      </Animated.View>
    </Animated.View>
  );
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
  const [activeModal, setActiveModal] = useState<
    "appointment" | "flags" | null
  >(null);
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
      <LinearGradient
        colors={["#0B1437", "#0F2060"]}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <ActivityIndicator color="#2563EB" size="large" />
      </LinearGradient>
    );
  }

  if (error || !report || !session) {
    return (
      <LinearGradient
        colors={["#0B1437", "#0F2060"]}
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 32,
        }}
      >
        <Text style={{ color: "#F87171", fontSize: 14, textAlign: "center" }}>
          {error || "Report unavailable"}
        </Text>
        <TouchableOpacity
          onPress={() => router.back()}
          style={{ marginTop: 20 }}
        >
          <Text style={{ color: "#60A5FA", fontSize: 14 }}>Go back</Text>
        </TouchableOpacity>
      </LinearGradient>
    );
  }

  const ps = report.patient_summary;
  const diagnoses = (report.interpreted_diagnoses ?? []).slice(0, 3);
  const apptItems =
    ps.selfCareGuidance?.map((g) => g.point).filter(Boolean) ?? [];
  const flagItems = (ps.medicationNotes ?? []).map((m) => `${m.drug}: ${m.note}`).filter(Boolean);
  const sessionName = session.session_name || "AI Doctor Consultation";

  return (
    <View style={{ flex: 1, backgroundColor: "#0B1437" }}>
      <StatusBar style="light" />

      {/* Header */}
      <LinearGradient
        colors={["#0B1437", "#0C1845"]}
        style={[s.header, { paddingTop: insets.top + 12 }]}
      >
        <TouchableOpacity
          style={s.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.75}
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text
            style={s.headerTitle}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {sessionName}
          </Text>
          <Text style={s.headerDate}>
            {fmtDate(session.completed_at ?? session.started_at)}
          </Text>
        </View>
        <View style={s.completeBadge}>
          <Text style={s.completeBadgeText}>Complete</Text>
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          s.container,
          { paddingBottom: insets.bottom + 48 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#60A5FA"
            colors={["#60A5FA"]}
          />
        }
      >
        {/* Emergency warning banner — always shown */}
        {report.emergency_warning?.triggered ? (
          <View style={s.emergencyBanner}>
            <Ionicons name="warning" size={20} color="#fff" style={{ flexShrink: 0 }} />
            <Text style={s.emergencyText}>{report.emergency_warning.message}</Text>
          </View>
        ) : (
          <View style={[s.emergencyBanner, { backgroundColor: "rgba(34,197,94,0.12)", borderColor: "rgba(34,197,94,0.30)" }]}>
            <Ionicons name="checkmark-circle" size={20} color="#22C55E" style={{ flexShrink: 0 }} />
            <Text style={[s.emergencyText, { color: "#22C55E", fontWeight: "600" }]}>
              No emergency warning signs were found in your answers.
            </Text>
          </View>
        )}

        {/* Downloadable PDF of this report (patient copy) */}
        <PdfButton path={`/api/reports/${report._id}/pdf`} label="Download report (PDF)" />

        {/* Specialty banner */}
        {!!ps.referralSpecialty && (
          <LinearGradient
            colors={["rgba(37,99,235,0.18)", "rgba(29,78,216,0.08)"]}
            style={s.specialtyBanner}
          >
            <Ionicons
              name="medical-outline"
              size={18}
              color="#60A5FA"
              style={{ flexShrink: 0 }}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.specialtyLabel}>Recommended Specialty</Text>
              <Text style={s.specialtyValue} numberOfLines={2}>
                {ps.referralSpecialty}
              </Text>
            </View>
          </LinearGradient>
        )}

        {/* Patient complaint summary */}
        <View style={s.card}>
          <View style={s.cardHeader}>
            <Ionicons name="document-text-outline" size={16} color="#60A5FA" style={{ flexShrink: 0 }} />
            <Text style={s.cardTitle}>Your Summary</Text>
          </View>
          <Text style={s.summaryText}>
            {ps.patientComplaintSummary?.trim() || "Your summary is not available for this consultation."}
          </Text>
        </View>

        {/* Research summary — always shown */}
        <View style={s.card}>
          <View style={s.cardHeader}>
            <Ionicons name="book-outline" size={16} color="#34D399" style={{ flexShrink: 0 }} />
            <Text style={[s.cardTitle, { color: "#34D399" }]}>What We Found</Text>
          </View>
          <Text style={s.summaryText}>
            {ps.researchSummary?.trim() || "We couldn't find specific reference material for your symptoms."}
          </Text>
        </View>

        {/* Possible conditions — likely/possible only (the backend sends no others) */}
        <View style={s.section}>
          <Text style={s.sectionLabel}>Possible Conditions ({diagnoses.length})</Text>
          {diagnoses.length > 0 ? diagnoses.map((d, i) => (
            <View key={i} style={s.diagCard}>
              <View style={s.diagRow}>
                <View style={s.rankBadge}>
                  <Text style={s.rankText}>{i + 1}</Text>
                </View>
                <Text style={s.diagName} numberOfLines={3}>{d.disease}</Text>
                <View style={[s.plausBadge, { backgroundColor: plausibilityBg(d.plausibility) }]}>
                  <Text style={[s.plausText, { color: plausibilityColor(d.plausibility) }]}>
                    {d.plausibility.charAt(0).toUpperCase() + d.plausibility.slice(1)}
                  </Text>
                </View>
              </View>
              {!!d.icdCode?.trim() && (
                <View style={s.icdRow}>
                  <Text style={s.icdLabel}>ICD-10</Text>
                  <Text style={s.icdCode}>{d.icdCode.trim()}</Text>
                </View>
              )}
              {/* Patient note */}
              <View style={{ backgroundColor: "rgba(96,165,250,0.07)", borderRadius: 8, padding: 10, borderWidth: 1, borderColor: "rgba(96,165,250,0.18)" }}>
                <Text style={{ color: "rgba(96,165,250,0.60)", fontSize: 9, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 4 }}>Patient Note</Text>
                <Text style={{ color: "rgba(255,255,255,0.65)", fontSize: 12, lineHeight: 18 }}>
                  {d.patientNote?.trim() || "No description is available for this condition."}
                </Text>
              </View>
            </View>
          )) : (
            <View style={s.emptyCard}>
              <Text style={s.emptyCardText}>No likely conditions were identified from your answers.</Text>
            </View>
          )}
        </View>

        {/* ── Session Scans ──────────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.sectionLabelRow}>
            <Text style={s.sectionLabel}>Scans & Imaging</Text>
            <View style={s.optionalBadge}>
              <Text style={s.optionalBadgeText}>Optional</Text>
            </View>
          </View>
          <Text style={s.scanHint}>
            Upload an X-ray, CT/MRI, or PDF report to get an AI analysis linked to your consultation findings. You can skip this and continue to book an appointment below.
          </Text>

          {/* Upload button */}
          <TouchableOpacity
            style={s.uploadScanBtn}
            onPress={uploadScan}
            disabled={uploading}
            activeOpacity={0.8}
          >
            {uploading ? (
              <ActivityIndicator size="small" color="#60A5FA" />
            ) : (
              <Ionicons name="cloud-upload-outline" size={16} color="#60A5FA" style={{ flexShrink: 0 }} />
            )}
            <Text style={s.uploadScanText}>
              {uploading ? "Uploading…" : "Upload Scan or Report"}
            </Text>
          </TouchableOpacity>

          {/* Existing scans */}
          {(report.session_scans ?? []).length > 0 ? (
            (report.session_scans ?? []).map((scan) => (
              <View key={scan._id} style={s.scanCard}>
                <View style={s.scanHeader}>
                  <View style={s.scanIconWrap}>
                    <Ionicons
                      name={scan.upload_type === "pdf" ? "document-outline" : "scan-outline"}
                      size={16}
                      color="#A78BFA"
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.scanFilename} numberOfLines={1}>
                      {scan.original_filename || (scan.upload_type === "pdf" ? "Document" : "Scan")}
                    </Text>
                    <Text style={s.scanDate}>
                      {scan.created_at ? new Date(scan.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : ""}
                    </Text>
                  </View>
                  <View style={[s.scanStatusBadge, { backgroundColor: scanStatusBg(scan.status) }]}>
                    <Text style={[s.scanStatusText, { color: scanStatusColor(scan.status) }]}>
                      {scanStatusLabel(scan.status)}
                    </Text>
                  </View>
                </View>

                {scan.status === "complete" && (
                  <>
                    <PdfButton path={`/api/images/${scan._id}/pdf`} label="Scan report (PDF)" />
                    <ShareScanButton imageId={scan._id} label={scan.original_filename} />
                  </>
                )}

                {/* Analysis result */}
                {scan.status === "complete" && scan.analysis_result?.summary ? (
                  <View style={s.scanBody}>
                    <Text style={s.scanBodyLabel}>AI Analysis</Text>
                    <Text style={s.scanBodyText}>{scan.analysis_result.summary}</Text>
                    {(scan.analysis_result.findings ?? []).length > 0 && (
                      <View style={s.scanFindings}>
                        {(scan.analysis_result.findings ?? []).map((f, i) => (
                          <View key={i} style={s.scanFindingRow}>
                            <View style={s.scanFindingDot} />
                            <Text style={s.scanFindingText}>{f}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                ) : null}

                {/* Clinical correlation */}
                {scan.clinical_correlation ? (
                  <View style={s.correlationBox}>
                    <View style={s.correlationHeader}>
                      <Ionicons name="git-merge-outline" size={14} color="#818CF8" style={{ flexShrink: 0 }} />
                      <Text style={s.correlationLabel}>Clinical Correlation</Text>
                    </View>
                    <Text style={s.correlationText}>{scan.clinical_correlation}</Text>
                  </View>
                ) : scan.status === "complete" ? (
                  <View style={s.correlationBox}>
                    <Text style={s.correlationPending}>
                      Clinical correlation not yet available.
                    </Text>
                  </View>
                ) : null}

                {/* Error message */}
                {(scan.status === "error" || scan.status === "unavailable") && scan.error_message ? (
                  <Text style={s.scanError}>{scan.error_message}</Text>
                ) : null}
              </View>
            ))
          ) : (
            <View style={s.emptyCard}>
              <Text style={s.emptyCardText}>No scans uploaded yet.</Text>
            </View>
          )}
        </View>

        {/* View Transcript */}
        <TouchableOpacity
          style={s.transcriptBtn}
          onPress={() =>
            router.push({
              pathname: "/transcript",
              params: { session_id },
            } as any)
          }
          activeOpacity={0.8}
        >
          <Ionicons
            name="chatbubbles-outline"
            size={16}
            color="#60A5FA"
            style={{ flexShrink: 0 }}
          />
          <Text style={s.transcriptBtnText}>View Consultation Transcript</Text>
          <Ionicons
            name="chevron-forward"
            size={14}
            color="rgba(96,165,250,0.6)"
            style={{ flexShrink: 0 }}
          />
        </TouchableOpacity>

        {/* Continue to Appointment — routes to doctor search */}
        <TouchableOpacity
          style={s.continueBtn}
          activeOpacity={0.8}
          onPress={() =>
            router.push({
              pathname: "/(patient)/find-doctor",
              params: {
                report_id: report?._id ?? "",
                specialty: ps.referralSpecialty ?? "",
                session_id: session_id ?? "",
              },
            } as any)
          }
        >
          <Ionicons
            name="calendar-outline"
            size={16}
            color="#4ADE80"
            style={{ flexShrink: 0 }}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.continuePrimary}>Continue to Appointment</Text>
            <Text style={s.continueSub}>
              Book with the recommended specialist
            </Text>
          </View>
          <Ionicons
            name="arrow-forward"
            size={14}
            color="rgba(74,222,128,0.55)"
            style={{ flexShrink: 0 }}
          />
        </TouchableOpacity>

        {/* Keep for Myself — explicit self-report: save without scheduling */}
        <TouchableOpacity
          style={s.doneBtn}
          activeOpacity={0.8}
          onPress={() => router.navigate('/(patient)/(tabs)/interview' as any)}
        >
          <Ionicons name="lock-closed-outline" size={16} color="rgba(255,255,255,0.55)" style={{ flexShrink: 0 }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.doneBtnText}>Keep for Myself</Text>
            <Text style={s.doneBtnSub}>Save this report without booking an appointment</Text>
          </View>
        </TouchableOpacity>

        <Text style={s.disclaimer}>
          This summary is generated by AI to help you prepare for your
          appointment. It is not a medical diagnosis.
        </Text>
      </ScrollView>

      {/* Draggable floating dot */}
      <FloatingDot
        apptItems={apptItems}
        flagItems={flagItems}
        onOpen={setActiveModal}
      />

      {/* Modal sheets */}
      <ModalSheet
        visible={activeModal === "appointment"}
        onClose={() => setActiveModal(null)}
        icon="heart-outline"
        title="Self-Care Guidelines"
        color="#22C55E"
        items={apptItems}
      />
      <ModalSheet
        visible={activeModal === "flags"}
        onClose={() => setActiveModal(null)}
        icon="medkit-outline"
        title="Medication Notes"
        color="#60A5FA"
        items={flagItems}
      />
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.06)",
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headerCenter: { flex: 1, minWidth: 0 },
  headerTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  headerDate: { color: "rgba(255,255,255,0.38)", fontSize: 11, marginTop: 2 },

  completeBadge: {
    flexShrink: 0,
    backgroundColor: "rgba(34,197,94,0.12)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "rgba(34,197,94,0.35)",
  },
  completeBadgeText: { color: "#22C55E", fontSize: 11, fontWeight: "700" },

  container: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },

  specialtyBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(37,99,235,0.25)",
  },
  specialtyLabel: {
    color: "rgba(255,255,255,0.40)",
    fontSize: 11,
    fontWeight: "600",
  },
  specialtyValue: {
    color: "#93C5FD",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },

  card: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    gap: 10,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { color: "#60A5FA", fontSize: 13, fontWeight: "700", flex: 1 },
  summaryText: {
    color: "rgba(255,255,255,0.80)",
    fontSize: 14,
    lineHeight: 22,
  },

  section: { gap: 8 },
  sectionLabel: {
    color: "rgba(255,255,255,0.40)",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginTop: 4,
  },
  sectionLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  optionalBadge: {
    backgroundColor: "rgba(148,163,184,0.14)",
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  optionalBadgeText: {
    color: "rgba(148,163,184,0.70)",
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  scanHint: {
    color: "rgba(255,255,255,0.38)",
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },

  diagCard: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    gap: 10,
  },
  diagRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  rankBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    flexShrink: 0,
    backgroundColor: "rgba(37,99,235,0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  rankText: { color: "#60A5FA", fontSize: 11, fontWeight: "800" },
  diagName: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    flex: 1,
    flexShrink: 1,
    lineHeight: 20,
  },
  plausBadge: {
    flexShrink: 0,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  plausText: { fontSize: 11, fontWeight: "700" },
  icdRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
    marginBottom: 2,
  },
  icdLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "rgba(255,255,255,0.38)",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  icdCode: {
    fontSize: 12,
    fontWeight: "700",
    color: "rgba(148,163,184,0.85)",
    backgroundColor: "rgba(148,163,184,0.10)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    overflow: "hidden",
  },
  diagNote: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },

  medNoteCard: {
    backgroundColor: "rgba(251,191,36,0.07)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(251,191,36,0.20)",
    gap: 6,
  },
  medNoteDrug: {
    color: "#FBBF24",
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },
  medNoteText: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },

  transcriptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(37,99,235,0.10)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(37,99,235,0.20)",
    marginTop: 4,
  },
  transcriptBtnText: {
    color: "#60A5FA",
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
  },

  continueBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(74,222,128,0.08)",
    borderRadius: 14,
    padding: 14,
    marginTop: 4,
    borderWidth: 1,
    borderColor: "rgba(74,222,128,0.22)",
  },
  continuePrimary: {
    color: "rgba(255,255,255,0.85)",
    fontWeight: "700",
    fontSize: 14,
  },
  continueSub: { color: "rgba(255,255,255,0.38)", fontSize: 12, marginTop: 1 },

  doneBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 14, padding: 14, marginTop: 4,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  doneBtnText: { color: 'rgba(255,255,255,0.70)', fontWeight: '700', fontSize: 14 },
  doneBtnSub: { color: 'rgba(255,255,255,0.32)', fontSize: 12, marginTop: 1 },

  disclaimer: {
    color: "rgba(255,255,255,0.20)",
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    paddingHorizontal: 8,
  },

  emergencyBanner: {
    backgroundColor: "#DC2626",
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.60)",
  },
  emergencyText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 21,
    flex: 1,
  },
  diagNoteCard: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
    gap: 4,
  },
  diagNoteDisease: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontWeight: "700",
  },
  diagNoteText: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    lineHeight: 20,
  },
  emptyCard: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
  },
  emptyCardText: {
    color: "rgba(255,255,255,0.35)",
    fontSize: 13,
    lineHeight: 20,
  },
  flagCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "rgba(239,68,68,0.08)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.22)",
  },
  flagText: {
    color: "rgba(255,255,255,0.80)",
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
    flexShrink: 1,
  },

  // ── Upload scan button ───────────────────────────────────────────────────────
  uploadScanBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: "rgba(37,99,235,0.10)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(96,165,250,0.22)",
    borderStyle: "dashed",
    marginBottom: 10,
  },
  uploadScanText: {
    color: "#60A5FA",
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },

  // ── Scan card ─────────────────────────────────────────────────────────────────
  scanCard: {
    backgroundColor: "rgba(167,139,250,0.06)",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(167,139,250,0.15)",
    gap: 12,
    marginBottom: 10,
  },
  scanHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  scanIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(167,139,250,0.10)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  scanFilename: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "700",
  },
  scanDate: {
    color: "rgba(255,255,255,0.35)",
    fontSize: 10,
    marginTop: 2,
  },
  scanStatusBadge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 0,
  },
  scanStatusComplete:   { backgroundColor: "rgba(52,211,153,0.10)"  },
  scanStatusProcessing: { backgroundColor: "rgba(251,191,36,0.10)"  },
  scanStatusError:      { backgroundColor: "rgba(248,113,113,0.10)" },
  scanStatusText: {
    fontSize: 10,
    fontWeight: "700",
  },
  scanBody: {
    gap: 6,
  },
  scanBodyLabel: {
    color: "rgba(255,255,255,0.40)",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  scanBodyText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 13,
    lineHeight: 20,
  },
  scanFindings: {
    gap: 5,
    marginTop: 4,
  },
  scanFindingRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  scanFindingDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#A78BFA",
    marginTop: 7,
    flexShrink: 0,
  },
  scanFindingText: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12,
    lineHeight: 18,
    flex: 1,
  },
  scanError: {
    color: "rgba(248,113,113,0.70)",
    fontSize: 12,
    lineHeight: 18,
  },

  // ── Clinical correlation box ──────────────────────────────────────────────────
  correlationBox: {
    backgroundColor: "rgba(99,102,241,0.08)",
    borderRadius: 11,
    padding: 12,
    borderWidth: 1,
    borderColor: "rgba(99,102,241,0.20)",
    gap: 7,
  },
  correlationHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  correlationLabel: {
    color: "#818CF8",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  correlationText: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 13,
    lineHeight: 21,
  },
  correlationPending: {
    color: "rgba(255,255,255,0.30)",
    fontSize: 12,
    fontStyle: "italic",
  },
});

// ── Modal Sheet Styles ────────────────────────────────────────────────────────

const m = StyleSheet.create({
  overlayWrap: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 40,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 24,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignSelf: "center",
    marginBottom: 18,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  sheetTitle: { fontSize: 17, fontWeight: "800", flex: 1 },
  closeBtn: { padding: 2, flexShrink: 0 },

  sheetItem: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 16,
    alignItems: "flex-start",
  },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 7, flexShrink: 0 },
  sheetText: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 14,
    lineHeight: 22,
    flex: 1,
  },

  emptyWrap: { alignItems: "center", paddingVertical: 32, gap: 10 },
  emptyText: {
    color: "rgba(255,255,255,0.30)",
    fontSize: 13,
    textAlign: "center",
  },
});

// ── Floating Dot Styles ───────────────────────────────────────────────────────

const dot = StyleSheet.create({
  wrap: {
    position: "absolute",
    top: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
  },
  menu: {
    backgroundColor: "rgba(10,18,50,0.97)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingVertical: 6,
    marginRight: 6,
    minWidth: 136,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 14,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  menuDivider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.08)",
    marginHorizontal: 10,
  },
  menuLabel: { fontSize: 13, fontWeight: "700" },

  pill: {
    width: 38,
    height: 62,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    backgroundColor: "rgba(255,255,255,0.09)",
    borderWidth: 1,
    borderRightWidth: 0,
    borderColor: "rgba(255,255,255,0.20)",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  pillOpen: {
    backgroundColor: "rgba(37,99,235,0.22)",
    borderColor: "rgba(37,99,235,0.55)",
  },
  line: {
    width: 16,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.50)",
  },
  badge: {
    position: "absolute",
    top: -7,
    left: -7,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#0B1437",
  },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  hint: {
    position: "absolute",
    right: 46,
    top: 18,
    backgroundColor: "rgba(37,99,235,0.92)",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  hintText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});
