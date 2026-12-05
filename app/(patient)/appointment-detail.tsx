import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, status as statusMeta, type as t } from "@/constants/theme";
import RateDoctorCard from "@/components/RateDoctorCard";
import ChatAttachment, { type ChatAttachmentMessage } from "@/components/ChatAttachment";
import {
  canUsePhotoPicker,
  choosePhoto,
  formatSize,
  pickDocument,
  readBase64,
  takePhoto,
  type ChatFile,
} from "@/utils/chatAttachment";
import { setActiveConversation } from "@/utils/pushNotifications";
import { connectSocket, joinConversation } from "@/utils/socket";
import { refreshUnreadReplies } from "@/utils/unreadReplies";
import * as Crypto from "expo-crypto";
import PrescriptionCard from "@/components/PrescriptionCard";
import { formatPKR, PAYMENT_STATUS_LABEL } from "@/utils/payment";

// ── Types ──────────────────────────────────────────────────────────────────────

interface QueryMessage extends ChatAttachmentMessage {
  _id: string;
  sender: "patient" | "doctor";
  message: string;
  created_at: string;
  read: boolean;
}

// Adds or replaces a message by _id (live events can arrive more than once)
function upsertMessage(list: QueryMessage[], msg: QueryMessage): QueryMessage[] {
  if (!msg?._id) return list;
  const i = list.findIndex((m) => m._id === msg._id);
  if (i === -1) return [...list, msg];
  const next = [...list];
  next[i] = { ...next[i], ...msg };
  return next;
}

interface DoctorProfile {
  _id: string;
  specialty: string;
  hospital_clinic: string;
  location?: { city?: string };
  profile_photo_url?: string;
  user_id?: { name: string };
}

interface TestUpload {
  _id: string;
  test_name: string;
  file_url: string;
  file_type: string;
  original_filename: string;
  uploaded_at: string;
}

interface Appointment {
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

  payment?: {
    required: boolean;
    amount: number;
    status: string;
    method: "card" | "easypaisa" | "jazzcash" | null;
    card_brand?: string;
    card_last4?: string;
    transaction_id?: string;
    rejection_reason?: string;
  };
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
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

function fmtTime(iso: string) {
  if (!iso) return "";

  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function confirmAsync(title: string, message: string): Promise<boolean> {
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

function alertError(message: string) {
  if (Platform.OS === "web") {
    window.alert(message);
  } else {
    Alert.alert("Error", message);
  }
}

// ── Status metadata ────────────────────────────────────────────────────────────

const STATUS_META: Record<string, { label: string; color: string; bg: string; border: string }> = Object.fromEntries(
  Object.entries(statusMeta).map(([k, v]) => [k, { label: v.label, color: v.fg, bg: v.bg, border: v.bg }]),
);

// ── Chat pieces ────────────────────────────────────────────────────────────────

function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return "Today";
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function doctorDisplayName(name?: string) {
  if (!name) return "Your doctor";
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
}

function Avatar({ name, photo, size }: { name?: string; photo?: string; size: number }) {
  const initial = (name || "D").replace(/^dr\.?\s*/i, "").charAt(0).toUpperCase() || "D";
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photo) return <Image source={{ uri: photo }} style={[box, ui.avatarImg]} />;
  return (
    <View style={[box, ui.avatarFallback]}>
      <Text style={[ui.avatarText, { fontSize: size * 0.42 }]}>{initial}</Text>
    </View>
  );
}

function MessageBubble({ msg, doctorName }: { msg: QueryMessage; doctorName?: string }) {
  const mine = msg.sender === "patient";

  // A scan the patient stopped sharing becomes a small centred note, not a bubble
  if (msg.kind === "shared_scan" && msg.revoked_at) {
    return (
      <View style={ui.systemRow}>
        <View style={ui.systemPill}>
          <Ionicons name="eye-off-outline" size={16} color={color.muted} />
          <Text style={ui.systemText}>
            {mine ? "You stopped sharing a scan" : "Scan no longer shared"}, {fmtTime(msg.created_at)}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[ui.msgRow, mine ? ui.msgRowMine : ui.msgRowTheirs]}>
      {!mine && <Avatar name={doctorName} size={26} />}
      <View style={[ui.bubble, mine ? ui.bubbleMine : ui.bubbleTheirs]}>
        {!!msg.message && <Text style={[ui.bubbleText, mine && ui.bubbleTextMine]}>{msg.message}</Text>}
        <ChatAttachment msg={msg} mine={mine} />
        <View style={ui.metaRow}>
          <Text style={[ui.metaText, mine && ui.metaTextMine]}>{fmtTime(msg.created_at)}</Text>
          {mine && (
            <Ionicons
              name={msg.read ? "checkmark-done" : "checkmark"}
              size={14}
              color={color.onPrimary}
              accessibilityLabel={msg.read ? "Seen" : "Sent"}
            />
          )}
        </View>
      </View>
    </View>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function AppointmentDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { appointment_id } = useLocalSearchParams<{ appointment_id: string }>();

  const [appt, setAppt] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [uploadingTest, setUploadingTest] = useState(false);
  const [pendingFile, setPendingFile] = useState<ChatFile | null>(null);
  // Chat for an ongoing consultation, details otherwise (feedback, prescription, payment)
  const [tab, setTab] = useState<"chat" | "details">("chat");
  const tabChosen = useRef(false);

  const scrollRef = useRef<ScrollView>(null);

  // ── Fetch appointment ────────────────────────────────────────────────────────

  useEffect(() => {
    if (!appointment_id) return;

    fetchAppointment();
  }, [appointment_id]);

  async function fetchAppointment() {
    setLoading(true);
    setError("");

    try {
      const token = await Storage.getAuthToken();

      const res = await fetch(`${API_URL}/api/appointments/${appointment_id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        throw new Error("Failed to load appointment");
      }

      const data: Appointment = await res.json();
      setAppt(data);
      if (!tabChosen.current) {
        tabChosen.current = true;
        setTab(data.status === "confirmed" ? "chat" : "details");
      }
    } catch (e: any) {
      setError(e.message ?? "Could not load appointment");
    } finally {
      setLoading(false);
    }
  }

  // ── Live messages ────────────────────────────────────────────────────────────

  // Tell the server the patient has seen the doctor's messages
  async function markRead() {
    try {
      const token = await Storage.getAuthToken();
      await fetch(`${API_URL}/api/appointments/${appointment_id}/queries/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      void refreshUnreadReplies(); // update the Appointments tab badge
    } catch {
      // Not critical — retried next time the screen opens
    }
  }

  useEffect(() => {
    if (!appointment_id) return;
    markRead();
    setActiveConversation(String(appointment_id)); // no push banners for this chat while it's open

    const socket = connectSocket();
    const mine = (p: any) => String(p?.appointmentId) === String(appointment_id);
    const onNew = (p: any) => {
      if (!mine(p)) return;
      setAppt((prev) => (prev ? { ...prev, queries: upsertMessage(prev.queries, p.message) } : prev));
      if (p.message?.sender === "doctor") markRead();
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    };
    const onUpdated = (p: any) => {
      if (mine(p)) setAppt((prev) => (prev ? { ...prev, queries: upsertMessage(prev.queries, p.message) } : prev));
    };
    const onRead = (p: any) => {
      if (!mine(p) || p.reader !== "doctor") return;
      setAppt((prev) => (prev ? { ...prev, queries: prev.queries.map((m) => (m.sender === "patient" ? { ...m, read: true } : m)) } : prev));
    };

    socket.on("message:new", onNew);
    socket.on("message:updated", onUpdated);
    socket.on("messages:read", onRead);
    const leave = joinConversation(String(appointment_id));
    return () => {
      socket.off("message:new", onNew);
      socket.off("message:updated", onUpdated);
      socket.off("messages:read", onRead);
      leave();
      setActiveConversation(null);
    };
  }, [appointment_id]);

  // ── Send message ─────────────────────────────────────────────────────────────

  // Attach: camera, photo library or a document (PDF / image file)
  function openAttachMenu() {
    const pick = async (picker: () => Promise<ChatFile | null>) => {
      try {
        const file = await picker();
        if (file) setPendingFile(file);
      } catch (e: any) {
        alertError(e.message ?? "Could not attach the file");
      }
    };
    const usePhotos = canUsePhotoPicker();
    const choices: { label: string; run: () => void }[] = [
      ...(usePhotos
        ? [
            { label: "Take photo", run: () => pick(takePhoto) },
            { label: "Photo library", run: () => pick(choosePhoto) },
          ]
        : []),
      { label: "Document (PDF or image)", run: () => pick(pickDocument) },
    ];

    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: "Send to your doctor", options: [...choices.map((c) => c.label), "Cancel"], cancelButtonIndex: choices.length },
        (i) => choices[i]?.run(),
      );
    } else if (Platform.OS === "web" || choices.length === 1) {
      choices[choices.length - 1].run();
    } else {
      Alert.alert("Send to your doctor", "JPG or PNG photos and PDF documents, up to 15 MB.", [
        ...choices.map((c) => ({ text: c.label, onPress: c.run })),
      ], { cancelable: true });
    }
  }

  async function sendMessage() {
    const msg = messageText.trim();
    const file = pendingFile;

    if ((!msg && !file) || !appt) return;

    setSending(true);

    try {
      const token = await Storage.getAuthToken();
      const attachment = file
        ? { file_base64: await readBase64(file), mime_type: file.mimeType, original_filename: file.name }
        : {};

      const res = await fetch(
        `${API_URL}/api/appointments/${appointment_id}/queries`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          // client_id lets the server drop a duplicate if this request is retried
          body: JSON.stringify({
            message: msg,
            ...attachment,
            client_id: Crypto.randomUUID(),
          }),
        },
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));

        throw new Error(err.error ?? "Failed to send");
      }

      const data = await res.json();

      setAppt((prev) =>
        prev
          ? {
              ...prev,
              queries: upsertMessage(prev.queries, data.query),
            }
          : prev,
      );

      setMessageText("");
      setPendingFile(null);

      setTimeout(() => {
        scrollRef.current?.scrollToEnd({
          animated: true,
        });
      }, 100);
    } catch (e: any) {
      alertError(e.message ?? "Could not send message");
    } finally {
      setSending(false);
    }
  }

  // ── Cancel appointment ────────────────────────────────────────────────────────

  async function handleCancel() {
    const confirmed = await confirmAsync(
      "Cancel Appointment",
      "Are you sure you want to cancel this appointment? This cannot be undone.",
    );

    if (!confirmed) return;

    setCancelling(true);

    try {
      const token = await Storage.getAuthToken();

      const res = await fetch(
        `${API_URL}/api/appointments/${appointment_id}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));

        throw new Error(err.error ?? "Failed to cancel");
      }

      setAppt((prev) =>
        prev
          ? {
              ...prev,
              status: "cancelled",
            }
          : prev,
      );
    } catch (e: any) {
      alertError(e.message ?? "Could not cancel");
    } finally {
      setCancelling(false);
    }
  }

  // ── Upload test result ────────────────────────────────────────────────────────
  //
  // WEB:
  // Uses browser FileReader because expo-file-system's readAsStringAsync
  // is not available on web.
  //
  // ANDROID / IOS:
  // Uses expo-file-system/legacy readAsStringAsync.
  //
  // This keeps the same upload API for all platforms.

  async function handleUploadTest() {
    let picked;

    try {
      picked = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
    } catch {
      alertError("Could not open file picker");
      return;
    }

    if (picked.canceled || !picked.assets?.[0]) {
      return;
    }

    const file = picked.assets[0];

    // 15MB guard
    if (file.size && file.size > 15 * 1024 * 1024) {
      alertError("File must be under 15MB");
      return;
    }

    setUploadingTest(true);

    try {
      let base64: string;

      // ───────────────────────────────────────────────────────────────────────
      // WEB
      // ───────────────────────────────────────────────────────────────────────

      if (Platform.OS === "web") {
        const response = await fetch(file.uri);

        if (!response.ok) {
          throw new Error("Could not read selected file");
        }

        const blob = await response.blob();

        base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();

          reader.onloadend = () => {
            try {
              const result = reader.result;

              if (typeof result !== "string") {
                reject(new Error("Could not convert file to Base64"));
                return;
              }

              // FileReader returns something like:
              //
              // data:application/pdf;base64,JVBERi0x...
              //
              // We only need the Base64 portion after the comma.

              const commaIndex = result.indexOf(",");

              if (commaIndex === -1) {
                reject(new Error("Invalid Base64 file data"));
                return;
              }

              const cleanBase64 = result.substring(commaIndex + 1);

              resolve(cleanBase64);
            } catch (error) {
              reject(error);
            }
          };

          reader.onerror = () => {
            reject(new Error("Could not read selected file"));
          };

          reader.readAsDataURL(blob);
        });
      }

      // ───────────────────────────────────────────────────────────────────────
      // ANDROID / IOS
      // ───────────────────────────────────────────────────────────────────────
      else {
        base64 = await FileSystem.readAsStringAsync(file.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }

      // ───────────────────────────────────────────────────────────────────────
      // Send Base64 to backend
      // ───────────────────────────────────────────────────────────────────────

      const token = await Storage.getAuthToken();

      const res = await fetch(
        `${API_URL}/api/appointments/${appointment_id}/test-uploads`,
        {
          method: "POST",

          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            file_base64: base64,

            mime_type: file.mimeType || "application/pdf",

            original_filename: file.name || "test-result",
          }),
        },
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));

        throw new Error(err.error ?? "Upload failed");
      }

      const data = await res.json();

      setAppt((prev) =>
        prev
          ? {
              ...prev,
              test_uploads: [...prev.test_uploads, data.upload],
            }
          : prev,
      );

      // Web uses browser alert
      if (Platform.OS === "web") {
        window.alert("Your test result has been sent to the doctor.");
      } else {
        Alert.alert(
          "Uploaded",
          "Your test result has been sent to the doctor.",
        );
      }
    } catch (e: any) {
      alertError(e.message ?? "Could not upload file");
    } finally {
      setUploadingTest(false);
    }
  }

  // ── Render states ──────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={s.center}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" accessibilityLabel="Loading appointment" />
      </View>
    );
  }

  if (error || !appt) {
    return (
      <View style={s.center}>
        <StatusBar style="dark" />
        <Text style={s.errorText}>{error || "Appointment not found"}</Text>

        <TouchableOpacity onPress={() => router.back()} style={s.retryBtn}>
          <Text style={s.retryText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const meta = STATUS_META[appt.status] ?? STATUS_META.no_show;

  const slot = appt.requested_slot;
  const doctor = appt.doctor_id;
  const doctorName = doctorDisplayName(doctor?.user_id?.name);

  const isOngoing = appt.status === "confirmed";

  const isCompleted = appt.status === "completed";

  const isPending = appt.status === "pending_admin_review";

  const canCancel = isOngoing || isPending;

  const canMessage = isOngoing;

  const testsRequested = appt.feedback?.tests_requested ?? [];

  const canUploadTests =
    (isOngoing || isCompleted) && testsRequested.length > 0;

  let chatClosedNote = "Chat is closed for this appointment.";
  if (isPending) chatClosedNote = "You can message your doctor once the appointment is confirmed.";
  else if (isCompleted) chatClosedNote = "This consultation has ended — messages are read-only.";

  const canSend = (!!messageText.trim() || !!pendingFile) && !sending;

  return (
    <View style={s.screen}>
      <StatusBar style="dark" />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Header — who the conversation is with */}

        <View style={[ui.header, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={ui.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={26} color={color.navy} />
          </TouchableOpacity>

          <Avatar name={doctor?.user_id?.name} photo={doctor?.profile_photo_url} size={42} />

          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={ui.headerName} numberOfLines={1}>
              {doctorName}
            </Text>

            {!!doctor?.specialty && (
              <Text style={ui.headerSub} numberOfLines={1}>
                {[doctor.specialty, doctor.hospital_clinic].filter(Boolean).join(", ")}
              </Text>
            )}
          </View>

          {/* Status sits on its own, right-aligned: a dot and one word */}
          <View style={ui.headerSubRow} accessibilityLabel={`Status: ${meta.label}`}>
            <View style={[ui.statusDot, { backgroundColor: meta.color }]} />
            <Text style={[ui.headerStatus, { color: meta.color }]}>{meta.label}</Text>
          </View>
        </View>

        {/* Chat / Details switch */}

        <View style={ui.tabs} accessibilityRole="tablist">
          {(["chat", "details"] as const).map((key) => {
            const active = tab === key;
            return (
              <TouchableOpacity
                key={key}
                style={[ui.tab, active && ui.tabActive]}
                onPress={() => setTab(key)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={key === "chat" ? "chatbubbles-outline" : "document-text-outline"}
                  size={16}
                  color={active ? color.navy : color.muted}
                />
                <Text style={[ui.tabText, active && ui.tabTextActive]}>
                  {key === "chat" ? "Chat" : "Details"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {tab === "chat" ? (
          <>
            <ScrollView
              ref={scrollRef}
              style={{ flex: 1 }}
              contentContainerStyle={ui.chatBody}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
            >
              {slot && (
                <View style={ui.systemRow}>
                  <View style={ui.slotPill}>
                    <Ionicons name="calendar-outline" size={12} color={color.primary} />
                    <Text style={ui.slotText}>
                      {fmtDate(slot.date)}, {slot.start_time} to {slot.end_time}
                    </Text>
                  </View>
                </View>
              )}

              {appt.queries.length === 0 ? (
                <View style={ui.emptyChat}>
                  <View style={ui.emptyIcon}>
                    <Ionicons name="chatbubbles-outline" size={26} color={color.primary} />
                  </View>
                  <Text style={ui.emptyTitle}>No messages yet</Text>
                  <Text style={ui.emptyText}>
                    {canMessage
                      ? `Ask ${doctorName} a question or share an update about how you feel.`
                      : chatClosedNote}
                  </Text>
                </View>
              ) : (
                appt.queries.map((msg, i) => {
                  const prev = appt.queries[i - 1];
                  const newDay = !prev || dayKey(prev.created_at) !== dayKey(msg.created_at);
                  return (
                    <Fragment key={msg._id}>
                      {newDay && (
                        <View style={ui.dayRow}>
                          <View style={ui.dayLine} />
                          <Text style={ui.dayText}>{dayLabel(msg.created_at)}</Text>
                          <View style={ui.dayLine} />
                        </View>
                      )}
                      <MessageBubble msg={msg} doctorName={doctor?.user_id?.name} />
                    </Fragment>
                  );
                })
              )}
            </ScrollView>

            {canMessage && pendingFile && (
              <View style={ui.attachPreview}>
                {pendingFile.isImage ? (
                  <Image source={{ uri: pendingFile.uri }} style={ui.attachThumb} />
                ) : (
                  <View style={[ui.attachThumb, ui.attachDocIcon]}>
                    <Ionicons name="document-text" size={22} color={color.primary} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={ui.attachName} numberOfLines={1}>{pendingFile.name}</Text>
                  <Text style={ui.attachMeta}>
                    {pendingFile.isImage ? "Photo" : "Document"}
                    {pendingFile.size ? `, ${formatSize(pendingFile.size)}` : ""}
                    {sending ? ". Sending…" : ". Add a message or tap send."}
                  </Text>
                </View>
                {!sending && (
                  <TouchableOpacity
                    onPress={() => setPendingFile(null)}
                    style={ui.attachRemove}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Remove attachment"
                  >
                    <Ionicons name="close" size={18} color={color.inkSoft} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {canMessage ? (
              <View style={[ui.composer, { paddingBottom: insets.bottom + 8 }]}>
                <TouchableOpacity
                  style={ui.attachBtn}
                  onPress={openAttachMenu}
                  disabled={sending}
                  activeOpacity={0.8}
                  accessibilityLabel="Attach a photo or document"
                >
                  <Ionicons name="add" size={26} color={color.primary} />
                </TouchableOpacity>

                <TextInput
                  style={ui.composerInput}
                  value={messageText}
                  onChangeText={setMessageText}
                  placeholder={`Message ${doctorName}…`}
                  placeholderTextColor={color.faint}
                  multiline
                  maxLength={1000}
                />

                <TouchableOpacity
                  style={[ui.sendBtn, !canSend && ui.sendBtnDisabled]}
                  onPress={sendMessage}
                  disabled={!canSend}
                  activeOpacity={0.8}
                  accessibilityLabel="Send message"
                >
                  {sending ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Ionicons name="send" size={17} color="#fff" />
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={[ui.closedBar, { paddingBottom: insets.bottom + 12 }]}>
                <Ionicons name="lock-closed-outline" size={18} color={color.muted} />
                <Text style={ui.closedText}>{chatClosedNote}</Text>
              </View>
            )}
          </>
        ) : (
          <ScrollView
            contentContainerStyle={[s.container, { paddingBottom: insets.bottom + 24 }]}
            showsVerticalScrollIndicator={false}
          >
            {/* Doctor */}

            <View style={s.card}>
              <View style={s.cardHeaderRow}>
                <Avatar name={doctor?.user_id?.name} photo={doctor?.profile_photo_url} size={52} />

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.docName} numberOfLines={1}>
                    {doctorName}
                  </Text>

                  <Text style={s.docSpecialty} numberOfLines={1}>
                    {doctor?.specialty ?? "Doctor"}
                    {doctor?.hospital_clinic ? `, ${doctor.hospital_clinic}` : ""}
                  </Text>
                </View>
              </View>

              {!!doctor?.location?.city && (
                <View style={s.infoRow}>
                  <Ionicons name="location-outline" size={16} color={color.faint} />
                  <Text style={s.infoText}>{doctor.location.city}</Text>
                </View>
              )}
            </View>

            {/* Appointment */}

            <View style={s.card}>
              <DetailRow icon="calendar-outline" label="Date" value={slot ? fmtDate(slot.date) : "Not set"} />
              <DetailRow icon="time-outline" label="Time" value={slot ? `${slot.start_time} to ${slot.end_time}` : "Not set"} />
              <DetailRow icon="pulse-outline" label="Status" value={meta.label} valueColor={meta.color} last />
            </View>

          {/* Doctor feedback */}

          {(isOngoing || isCompleted) && (
            <View style={s.feedbackCard}>
              <View style={s.feedbackHeader}>
                <Ionicons
                  name="document-text-outline"
                  size={16}
                  color={color.navy}
                />

                <Text style={s.feedbackTitle}>Doctor's notes</Text>
              </View>

              {appt.feedback ? (
                <>
                  {appt.feedback.notes ? (
                    <Text style={s.feedbackText}>{appt.feedback.notes}</Text>
                  ) : null}

                  {appt.feedback.recommendation ? (
                    <>
                      <Text style={s.feedbackLabel}>Recommendation</Text>

                      <Text style={s.feedbackText}>
                        {appt.feedback.recommendation}
                      </Text>
                    </>
                  ) : null}
                </>
              ) : (
                <Text style={s.feedbackPending}>
                  {isOngoing
                    ? "Your doctor will add notes here when the appointment is complete."
                    : "Your doctor didn't add notes for this appointment."}
                </Text>
              )}
            </View>
          )}

          {/* Prescription from the doctor (shown once issued) */}

          {(isOngoing || isCompleted) && appointment_id && (
            <PrescriptionCard appointmentId={appointment_id} />
          )}

          {/* Tests requested + upload */}

          {canUploadTests && (
            <View style={s.testsCard}>
              <View style={s.feedbackHeader}>
                <Ionicons name="flask-outline" size={18} color={color.navy} />

                <Text style={s.feedbackTitle}>Tests your doctor asked for</Text>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 6,
                  marginTop: 4,
                }}
              >
                {testsRequested.map((t, i) => (
                  <View key={i} style={s.testChip}>
                    <Text style={s.testChipText}>{t}</Text>
                  </View>
                ))}
              </View>

              {/* Upload button */}

              <TouchableOpacity
                style={[s.uploadBtn, uploadingTest && s.btnDisabled]}
                onPress={handleUploadTest}
                disabled={uploadingTest}
                activeOpacity={0.8}
              >
                {uploadingTest ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Ionicons
                      name="cloud-upload-outline"
                      size={16}
                      color="#fff"
                    />

                    <Text style={s.uploadBtnText}>Upload test results</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Already uploaded results */}

              {appt.test_uploads.length > 0 && (
                <View
                  style={{
                    marginTop: 12,
                    gap: 8,
                  }}
                >
                  <Text style={s.uploadedLabel}>Uploaded</Text>

                  {appt.test_uploads.map((u) => (
                    <TouchableOpacity
                      key={u._id}
                      style={s.uploadedRow}
                      onPress={() => Linking.openURL(u.file_url)}
                      activeOpacity={0.75}
                    >
                      <Ionicons
                        name={
                          u.file_type === "image"
                            ? "image-outline"
                            : "document-text-outline"
                        }
                        size={18}
                        color={color.primary}
                      />

                      <Text style={s.uploadedFilename} numberOfLines={1}>
                        {u.original_filename || "Test result"}
                      </Text>

                      <Ionicons
                        name="open-outline"
                        size={18}
                        color={color.faint}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Payment */}

          {appt.payment?.required && (
            <View style={s.card}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={s.paymentLabel}>Consultation fee</Text>
                <Text style={s.paymentAmount}>{formatPKR(appt.payment.amount)}</Text>
              </View>
              <Text
                style={[
                  s.paymentStatus,
                  ["unpaid", "rejected"].includes(appt.payment.status) && { color: color.warningText },
                  ["paid", "verified"].includes(appt.payment.status) && { color: color.successText },
                ]}
              >
                {PAYMENT_STATUS_LABEL[appt.payment.status] ?? appt.payment.status}
                {appt.payment.method === "card" && appt.payment.card_last4
                  ? `, ${appt.payment.card_brand} ending ${appt.payment.card_last4}`
                  : appt.payment.transaction_id
                    ? `, transaction ${appt.payment.transaction_id}`
                    : ""}
              </Text>
              {appt.payment.status === "rejected" && appt.payment.rejection_reason ? (
                <Text style={[s.paymentStatus, { color: color.dangerText }]}>{appt.payment.rejection_reason}</Text>
              ) : null}
              {appt.payment.status === "refund_due" && (
                <Text style={s.paymentStatus}>Your payment will be refunded by CureSense.</Text>
              )}
              {isPending && ["unpaid", "rejected"].includes(appt.payment.status) && (
                <TouchableOpacity
                  style={s.payBtn}
                  activeOpacity={0.85}
                  onPress={() =>
                    router.push({
                      pathname: "/(patient)/payment",
                      params: { appointment_id: appt._id, doctor_name: doctor?.user_id?.name ?? "" },
                    } as any)
                  }
                >
                  <Ionicons name="card-outline" size={16} color="#fff" />
                  <Text style={s.payBtnText}>Pay now</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Pending info note */}

          {isPending && (
            <View style={s.infoNote}>
              <Ionicons
                name="information-circle-outline"
                size={20}
                color={color.warning}
              />

              <Text style={s.infoNoteText}>
                Your appointment request is being reviewed. You'll be notified
                once confirmed.
              </Text>
            </View>
          )}

          {/* Cancelled note */}

          {appt.status === "cancelled" && (
            <View
              style={[
                s.infoNote,
                { borderColor: color.dangerLine, backgroundColor: color.dangerSoft },
              ]}
            >
              <Ionicons name="close-circle-outline" size={20} color={color.danger} />

              <Text
                style={[
                  s.infoNoteText,
                  { color: color.dangerText },
                ]}
              >
                This appointment has been cancelled.
              </Text>
            </View>
          )}

          {/* Rate your doctor — once the case is completed */}

          {isCompleted && (
            <RateDoctorCard appointmentId={appt._id} doctorName={doctor?.user_id?.name} />
          )}

          {/* Cancel button */}

          {canCancel && (
            <TouchableOpacity
              style={[s.cancelBtn, cancelling && s.btnDisabled]}
              onPress={handleCancel}
              disabled={cancelling}
              activeOpacity={0.78}
            >
              {cancelling ? (
                <ActivityIndicator color={color.danger} size="small" />
              ) : (
                <>
                  <Ionicons
                    name="close-circle-outline"
                    size={16}
                    color={color.dangerText}
                  />

                  <Text style={s.cancelBtnText}>Cancel appointment</Text>
                </>
              )}
            </TouchableOpacity>
          )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function DetailRow({
  icon,
  label,
  value,
  valueColor,
  last,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
  valueColor?: string;
  last?: boolean;
}) {
  return (
    <View style={[ui.detailRow, !last && ui.detailRowDivider]}>
      <Ionicons name={icon} size={18} color={color.faint} />
      <Text style={ui.detailLabel}>{label}</Text>
      <Text style={[ui.detailValue, valueColor ? { color: valueColor } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl, backgroundColor: color.bg },
  errorText: { ...t.body, color: color.dangerText, textAlign: "center" },
  retryBtn: {
    minHeight: layout.tapTarget, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1,
    borderColor: color.primaryLine, backgroundColor: color.surface, alignItems: "center", justifyContent: "center",
  },
  retryText: { ...t.bodyStrong, color: color.primary },

  container: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", padding: layout.gutter, gap: space.lg },

  card: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.sm },
  cardHeaderRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  docName: { ...t.heading },
  docSpecialty: { ...t.body, color: color.muted },
  infoRow: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs },
  infoText: { ...t.caption },

  paymentLabel: { ...t.body, color: color.muted },
  paymentAmount: { fontFamily: font.bold, fontSize: 20, color: color.navy },
  paymentStatus: { ...t.label },
  payBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, marginTop: space.sm,
    minHeight: 48, borderRadius: radius.md, backgroundColor: color.primary,
  },
  payBtnText: { ...t.bodyStrong, color: color.onPrimary },

  feedbackCard: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.sm },
  feedbackHeader: { flexDirection: "row", alignItems: "center", gap: space.sm },
  feedbackTitle: { ...t.heading, color: color.navy },
  feedbackLabel: { ...t.label, marginTop: space.sm },
  feedbackText: { ...t.body },
  feedbackPending: { ...t.body, color: color.muted },

  testsCard: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.sm },
  testChip: { paddingVertical: 6, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.primaryTint },
  testChipText: { fontFamily: font.semibold, fontSize: 14, color: color.navy },
  uploadBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, marginTop: space.sm,
    minHeight: 48, borderRadius: radius.md, backgroundColor: color.primary,
  },
  uploadBtnText: { ...t.bodyStrong, color: color.onPrimary },
  uploadedLabel: { ...t.label },
  uploadedRow: {
    flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 48, paddingHorizontal: space.md,
    borderRadius: radius.md, borderWidth: 1, borderColor: color.line, backgroundColor: color.surfaceAlt,
  },
  uploadedFilename: { ...t.body, flex: 1 },

  infoNote: {
    flexDirection: "row", alignItems: "flex-start", gap: space.sm, padding: space.md, borderRadius: radius.md,
    borderWidth: 1, borderColor: color.warning, backgroundColor: color.warningSoft,
  },
  infoNoteText: { ...t.body, flex: 1, color: color.warningText },

  cancelBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, minHeight: 48,
    borderRadius: radius.md, borderWidth: 1, borderColor: color.dangerLine, backgroundColor: color.surface,
  },
  cancelBtnText: { ...t.bodyStrong, color: color.dangerText },
  btnDisabled: { opacity: 0.5 },
});

// ── Chat layout styles ─────────────────────────────────────────────────────────

const ui = StyleSheet.create({
  header: {
    flexDirection: "row", alignItems: "center", gap: space.md, paddingLeft: space.sm, paddingRight: space.lg, paddingBottom: space.md,
    backgroundColor: color.surface,
  },
  backBtn: { width: layout.tapTarget, height: layout.tapTarget, alignItems: "center", justifyContent: "center" },
  headerName: { ...t.heading, color: color.navy },
  headerSubRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  headerStatus: { ...t.label },
  headerSub: { ...t.caption, color: color.muted, marginTop: 2 },

  avatarImg: { backgroundColor: color.surfaceAlt },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: color.primaryTint },
  avatarText: { fontFamily: font.bold, color: color.navy },

  tabs: {
    flexDirection: "row", backgroundColor: color.surface, paddingHorizontal: layout.gutter,
    borderBottomWidth: 1, borderBottomColor: color.line,
  },
  tab: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48,
    borderBottomWidth: 3, borderBottomColor: "transparent",
  },
  tabActive: { borderBottomColor: color.navy },
  tabText: { ...t.bodyStrong, color: color.muted },
  tabTextActive: { color: color.navy },

  chatBody: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", padding: layout.gutter, gap: space.sm },
  systemRow: { alignItems: "center", marginVertical: space.xs },
  slotPill: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: space.md,
    borderRadius: radius.pill, backgroundColor: color.primarySoft, borderWidth: 1, borderColor: color.primaryLine,
  },
  slotText: { ...t.label, color: color.navy },
  systemPill: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: space.md,
    borderRadius: radius.pill, backgroundColor: color.surfaceAlt,
  },
  systemText: { ...t.caption, color: color.muted },
  dayRow: { flexDirection: "row", alignItems: "center", gap: space.sm, marginVertical: space.sm },
  dayLine: { flex: 1, height: 1, backgroundColor: color.line },
  dayText: { ...t.label },

  msgRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  msgRowMine: { justifyContent: "flex-end", paddingLeft: space.xxl },
  msgRowTheirs: { justifyContent: "flex-start", paddingRight: space.xxl },
  bubble: { maxWidth: "100%", flexShrink: 1, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, gap: space.xs },
  bubbleMine: { backgroundColor: color.primary, borderBottomRightRadius: space.xs },
  bubbleTheirs: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderBottomLeftRadius: space.xs },
  bubbleText: { ...t.body },
  bubbleTextMine: { color: color.onPrimary },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  metaText: { ...t.caption },
  metaTextMine: { color: "rgba(255,255,255,0.85)" },

  emptyChat: { alignItems: "center", gap: space.sm, paddingVertical: space.xxl, paddingHorizontal: space.xl },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  emptyTitle: { ...t.heading, textAlign: "center" },
  emptyText: { ...t.body, color: color.muted, textAlign: "center" },

  composer: {
    flexDirection: "row", alignItems: "flex-end", gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm,
    backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line,
  },
  composerInput: {
    flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: space.md, paddingTop: 11, paddingBottom: 11,
    borderRadius: 22, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.bg,
    fontFamily: font.regular, fontSize: 16, color: color.ink,
  },
  attachBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  sendBtnDisabled: { backgroundColor: color.disabled },

  attachPreview: {
    flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, marginHorizontal: space.md, marginBottom: space.sm,
    borderRadius: radius.md, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line,
  },
  attachThumb: { width: 48, height: 48, borderRadius: radius.sm },
  attachDocIcon: { alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  attachName: { ...t.bodyStrong },
  attachMeta: { ...t.caption },
  attachRemove: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.surfaceAlt },

  closedBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingTop: space.md, paddingHorizontal: space.lg,
    backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line,
  },
  closedText: { ...t.body, color: color.muted, flexShrink: 1, textAlign: "center" },

  detailRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  detailRowDivider: { borderBottomWidth: 1, borderBottomColor: color.line },
  detailLabel: { ...t.body, color: color.muted, flex: 1 },
  detailValue: { ...t.bodyStrong, flexShrink: 1, textAlign: "right" },
});
