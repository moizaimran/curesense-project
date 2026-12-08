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
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "@/constants/api";
import { color } from "@/constants/theme";
import RateDoctorCard from "@/components/RateDoctorCard";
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
import { markLocalSeen } from "@/utils/unseenCompleted";
import * as Crypto from "expo-crypto";
import PrescriptionCard from "@/components/PrescriptionCard";
import { formatPKR, PAYMENT_STATUS_LABEL } from "@/utils/payment";
import {
  alertError, confirmAsync, dayKey, dayLabel, doctorDisplayName, fmtDate, STATUS_META, upsertMessage,
  type Appointment,
} from "@/components/appointments/detail/model";
import { Avatar, DetailRow, MessageBubble } from "@/components/appointments/detail/parts";
import { s, ui } from "@/components/appointments/detail/styles";

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function AppointmentDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  // `tab` is set when opened from a notification (e.g. a new prescription → details)
  // `from_payment` is set when arriving from the payment screen — back should go to the appointments tab
  const { appointment_id, tab: requestedTab, from_payment } = useLocalSearchParams<{ appointment_id: string; tab?: string; from_payment?: string }>();

  const [appt, setAppt] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [dischargeSummary, setDischargeSummary] = useState<string | null>(null);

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
        const asked = requestedTab === "chat" || requestedTab === "details" ? requestedTab : null;
        setTab(asked ?? (data.status === "confirmed" ? "chat" : "details"));
      }

      // Clear the "new completed" badge for this appointment.
      // markLocalSeen registers the ID in the store immediately so that
      // fetchData re-runs (triggered when the patient navigates back) don't
      // reset the count before the server PATCH resolves.
      if (data.status === "completed" && !data.patient_seen_completed_at) {
        markLocalSeen(String(data._id));
        fetch(`${API_URL}/api/appointments/${appointment_id}/seen-completed`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      }
    } catch (e: any) {
      setError(e.message ?? "Could not load appointment");
    } finally {
      setLoading(false);
    }
  }

  // ── Discharge summary (completed appointments only) ──────────────────────────
  // The summary is generated asynchronously on the backend (up to ~30s after
  // the doctor marks complete). Poll up to 4 times × 8s until it arrives.

  useEffect(() => {
    if (!appt || appt.status !== "completed" || !appointment_id) return;
    let cancelled = false;
    let attempts = 0;
    const MAX_ATTEMPTS = 4;

    async function tryFetch() {
      if (cancelled || attempts >= MAX_ATTEMPTS) return;
      attempts++;
      try {
        const token = await Storage.getAuthToken();
        const res = await fetch(
          `${API_URL}/api/appointments/${appointment_id}/discharge-summary`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const text = data?.discharge_summary?.summary || null;
        if (text) {
          setDischargeSummary(text);
          return; // got it — stop polling
        }
        // Not ready yet — retry after 8s
        if (!cancelled && attempts < MAX_ATTEMPTS) {
          setTimeout(tryFetch, 8_000);
        }
      } catch {
        // Non-critical — silently skip if unavailable
      }
    }

    tryFetch();
    return () => { cancelled = true; };
  }, [appt?.status, appointment_id]);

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

  const isAwaitingPayment = appt.status === "awaiting_payment";

  const isPendingReview = appt.status === "pending_admin_review";

  const isPending = isAwaitingPayment || isPendingReview;

  const canCancel = isOngoing || isPending;

  const canMessage = isOngoing;

  const testsRequested = appt.feedback?.tests_requested ?? [];

  const canUploadTests =
    (isOngoing || isCompleted) && testsRequested.length > 0;

  let chatClosedNote = "Chat is closed for this appointment.";
  if (isAwaitingPayment) chatClosedNote = "Complete your payment to get started with this appointment.";
  else if (isPendingReview) chatClosedNote = "You can message your doctor once the appointment is confirmed.";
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
            onPress={() => from_payment ? router.replace("/(patient)/(tabs)/chat" as any) : router.back()}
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
              <DetailRow icon="pulse-outline" label="Status" value={meta.label} valueColor={meta.color} last={!appt.session_name} />
              {!!appt.session_name && (
                <DetailRow icon="document-text-outline" label="Consultation" value={appt.session_name} last />
              )}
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
                  appt.payment.status === "unpaid" && { color: color.warningText },
                  ["paid", "verified"].includes(appt.payment.status) && { color: color.successText },
                ]}
              >
                {PAYMENT_STATUS_LABEL[appt.payment.status] ?? appt.payment.status}
                {appt.payment.method === "card" && appt.payment.card_last4
                  ? `, ${appt.payment.card_brand} ending ${appt.payment.card_last4}`
                  : ""}
              </Text>
              {appt.payment.status === "refund_due" && (
                <Text style={s.paymentStatus}>Your payment will be refunded by CureSense.</Text>
              )}
              {(isAwaitingPayment || isPendingReview) && appt.payment.status === "unpaid" && (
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

          {isAwaitingPayment && (
            <View style={s.infoNote}>
              <Ionicons name="card-outline" size={20} color={color.warning} />
              <Text style={s.infoNoteText}>
                Your slot is reserved. Complete your payment above to submit the appointment for review.
              </Text>
            </View>
          )}

          {isPendingReview && (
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

          {/* Discharge summary — shown once generated for completed appointments */}

          {isCompleted && (
            <View style={s.feedbackCard}>
              <View style={s.feedbackHeader}>
                <Ionicons name="document-outline" size={16} color={color.navy} />
                <Text style={s.feedbackTitle}>Discharge summary</Text>
              </View>
              {dischargeSummary ? (
                <Text style={s.feedbackText}>{dischargeSummary}</Text>
              ) : (
                <Text style={s.feedbackPending}>
                  Summary is being prepared and will appear here shortly.
                </Text>
              )}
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
