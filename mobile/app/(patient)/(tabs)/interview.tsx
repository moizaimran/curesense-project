import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { bodyMapStore } from "@/utils/bodyMapStore";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import MCQInput from "@/components/interview/MCQInput";
import NumberInput from "@/components/interview/NumberInput";
import ScaleInput from "@/components/interview/ScaleInput";
import YesNoInput from "@/components/interview/YesNoInput";
import { Button } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, shadow, space, type as t } from "@/constants/theme";

// ── Types ──────────────────────────────────────────────────────────────────────

type Stage = "checking" | "greeting" | "question";

type QuestionType = "yes_no" | "mcq" | "scale" | "text" | "number";

const SESSION_KEY = "current_session_id";

const OPENING_QUESTION =
  "What's been bothering you lately? Please describe your main symptom or concern.";

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function InterviewScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [stage, setStage] = useState<Stage>("checking");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentQ, setCurrentQ] = useState("");
  const [questionType, setQuestionType] = useState<QuestionType>("text");
  const [options, setOptions] = useState<string[]>([]);
  const [turnCount, setTurnCount] = useState(0);
  const [isFirstQ, setIsFirstQ] = useState(true);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [emergencyBanner, setEmergencyBanner] = useState<string | null>(null);


  const { resumeSessionId } = useLocalSearchParams<{ resumeSessionId?: string }>();

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [pendingAudioUrl, setPendingAudioUrl] = useState<string | null>(null);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  // ── When returning from body map, pre-fill the text input ───────────────────
  // Using a focus effect + module store avoids remount issues with router.navigate.

  useFocusEffect(
    useCallback(() => {
      if (stage !== "question") return;
      const answer = bodyMapStore.take();
      if (answer) setTextInput(answer);
    }, [stage]),
  );

  // ── On mount: always show greeting ───────────────────────────────────────────

  useEffect(() => {
    setStage("greeting");
  }, []);

  // ── Resume a specific session when navigated from Reports tab ────────────────

  useEffect(() => {
    if (!resumeSessionId) return;
    resumeSpecificSession(resumeSessionId);
  }, [resumeSessionId]);

  async function resumeSpecificSession(id: string) {
    setStage("checking");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/sessions/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) { setStage("greeting"); return; }

      const session = await res.json();

      if (session.status !== "in_progress") { setStage("greeting"); return; }

      await Storage.setItemAsync(SESSION_KEY, session._id);

      const transcript: any[] = session.transcript ?? [];
      const lastTurn = transcript.length > 0 ? transcript[transcript.length - 1] : null;

      const rawLastQ = lastTurn?.assistant_message ?? OPENING_QUESTION;
      const { question: lastQ, emergency: lastEmergency } = parseEmergency(rawLastQ);
      if (lastEmergency) setEmergencyBanner(lastEmergency);

      const validQuestionTypes: QuestionType[] = ["yes_no", "mcq", "scale", "text", "number"];
      const resumedType: QuestionType = validQuestionTypes.includes(lastTurn?.question_type)
        ? lastTurn.question_type : "text";
      const resumedOptions = Array.isArray(lastTurn?.question_options) ? lastTurn.question_options : [];

      setSessionId(session._id);
      setTurnCount(session.turn_count ?? 0);
      setIsFirstQ((session.turn_count ?? 0) === 0);
      setCurrentQ(lastQ);
      setQuestionType(resumedType);
      setOptions(resumedOptions);
      setTextInput("");
      setStage("question");
    } catch {
      setStage("greeting");
    }
  }

  // ── Extract emergency safety sentence from AI message ───────────────────────
  // The LLM prepends one safety sentence containing "1122" / "emergency" when it
  // detects danger signs. We split it out so it can be shown as a persistent banner.

  function parseEmergency(raw: string): { question: string; emergency: string | null } {
    const sentences = raw.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [raw];
    const emergencyParts: string[] = [];
    const questionParts: string[] = [];

    for (const s of sentences) {
      if (/1122|emergency services|emergency department/i.test(s)) {
        emergencyParts.push(s.trim());
      } else {
        questionParts.push(s.trim());
      }
    }

    return {
      question: questionParts.join(" ").trim() || raw.trim(),
      emergency: emergencyParts.length > 0 ? emergencyParts.join(" ") : null,
    };
  }

  // ── Blink + slide transition ────────────────────────────────────────────────

  function transitionToQuestion(q: string, type: QuestionType, opts: string[]) {
    const { question, emergency } = parseEmergency(q);
    if (emergency) setEmergencyBanner(emergency);
    setCurrentQ(question);
    setQuestionType(type);
    setOptions(opts);
    if (type !== "text") {
      setTextInput("");
      setPendingAudioUrl(null);
    }

    opacity.setValue(0);
    translateY.setValue(28);

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),

      Animated.spring(translateY, {
        toValue: 0,
        tension: 90,
        friction: 9,
        useNativeDriver: true,
      }),
    ]).start();
  }

  // ── Start new session ───────────────────────────────────────────────────────

  const startInterview = useCallback(async () => {
    setStarting(true);

    try {
      const token = await Storage.getAuthToken();

      const res = await fetch(`${API_URL}/api/sessions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error ?? "Could not start session");
      }

      await Storage.setItemAsync(SESSION_KEY, data._id);

      setSessionId(data._id);
      setTurnCount(0);
      setIsFirstQ(true);

      setCurrentQ(OPENING_QUESTION);
      setQuestionType("text");
      setOptions([]);
      setTextInput("");

      opacity.setValue(0);
      translateY.setValue(30);

      setStage("question");

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),

        Animated.spring(translateY, {
          toValue: 0,
          tension: 80,
          friction: 8,
          useNativeDriver: true,
        }),
      ]).start();
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to start session.");
    } finally {
      setStarting(false);
    }
  }, []);

  // ── Send text turn ───────────────────────────────────────────────────────────

  async function sendTurn(patientText: string) {
    if (!patientText.trim() || sending || !sessionId) {
      return;
    }

    const sid = sessionId;

    setSending(true);
    setTextInput("");

    try {
      const token = await Storage.getAuthToken();

      const res = await fetch(`${API_URL}/api/sessions/${sid}/turn`, {
        method: "POST",

        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          patient_text: patientText,
          ...(pendingAudioUrl ? { voice_message_url: pendingAudioUrl } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        opacity.setValue(1);

        // 409/410: session already ended or expired; session_status "failed": report could not be generated
        const reportFailed = data.session_status === "failed";
        if (reportFailed || res.status === 409 || res.status === 410) {
          await Storage.deleteItemAsync(SESSION_KEY);
          setSessionId(null);
          setTurnCount(0);
          setStage("greeting");
          Alert.alert(
            reportFailed ? "Report could not be generated" : "Interview ended",
            reportFailed
              ? "Your answers were saved, but the analysis service had a problem, so this interview has ended. You can find it under Reports. Please start a new interview."
              : (data.error ?? "This interview has ended. Please start a new one."),
            [
              { text: "Not now", style: "cancel" },
              { text: "Start New Interview", onPress: () => { void startInterview(); } },
            ],
          );
          return;
        }

        Alert.alert("Error", data.error ?? "Something went wrong.");

        return;
      }

      setTurnCount((t) => t + 1);
      setIsFirstQ(false);

      setPendingAudioUrl(null);

      if (data.status === "complete") {
        await Storage.deleteItemAsync(SESSION_KEY);

        router.push({
          pathname: "/transcript",
          params: {
            session_id: sid,
          },
        } as any);
      } else {
        transitionToQuestion(
          data.message ?? "",
          (data.questionType as QuestionType) ?? "text",
          Array.isArray(data.options) ? data.options : [],
        );
      }
    } catch (error) {
      opacity.setValue(1);
      setPendingAudioUrl(null);
      Alert.alert("Connection Error", "Could not reach the server.");
    } finally {
      setSending(false);
    }
  }

  // ── Voice recording → transcribe → fill input ────────────────────────────────

  async function toggleRecording() {
    if (isRecording) {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      setIsRecording(false);

      const uri = audioRecorder.uri;
      if (!uri) {
        Alert.alert("Recording Error", "No audio was captured. Please try again.");
        return;
      }

      if (!sessionId) return;

      setIsTranscribing(true);

      try {
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });

        const token = await Storage.getAuthToken();

        const res = await fetch(`${API_URL}/api/sessions/${sessionId}/transcribe`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ patient_audio_base64: base64, mime_type: "audio/m4a" }),
        });

        const data = await res.json();

        if (!res.ok) {
          Alert.alert("Transcription Error", data.error ?? "Could not transcribe audio.");
          return;
        }

        setTextInput(data.transcribedText ?? "");
        setPendingAudioUrl(data.audioUrl ?? null);
      } catch (err) {
        console.error("[transcribe] fetch error:", err);
        Alert.alert("Error", String(err));
      } finally {
        setIsTranscribing(false);
      }
    } else {
      if (sending) return;

      const status = await requestRecordingPermissionsAsync();

      if (!status.granted) {
        Alert.alert("Permission required", "Microphone access is needed to record.");
        return;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  if (stage === "checking") {
    return (
      <View style={[s.center, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" />
        <Text style={[t.body, { color: color.muted, marginTop: space.md }]}>Getting your consultation ready</Text>
      </View>
    );
  }

  if (stage === "greeting") {
    return <GreetingScreen onStart={startInterview} starting={starting} insets={insets} />;
  }

  function confirmNewConsultation() {
    Alert.alert(
      "Start a new consultation?",
      "This one is saved. You can pick it up again from the Reports tab.",
      [
        { text: "Keep going", style: "cancel" },
        {
          text: "Start new",
          onPress: () => {
            setSessionId(null);
            setTurnCount(0);
            setIsFirstQ(true);
            setCurrentQ("");
            setTextInput("");
            setPendingAudioUrl(null);
            setEmergencyBanner(null);
            setStage("greeting");
          },
        },
      ],
    );
  }

  return (
    <View style={s.screen}>
      <StatusBar style="dark" />

      {/* Header: where you are in the consultation, and a way out */}
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <View style={{ flex: 1 }}>
          <Text style={t.label}>Consultation</Text>
          <Text style={t.heading} accessibilityRole="header">
            Question {turnCount + 1}
          </Text>
        </View>
        <Button label="Start new" variant="ghost" icon="add" compact onPress={confirmNewConsultation} />
      </View>
      <View style={s.progressTrack}>
        <View style={[s.progressFill, { width: `${Math.min(100, (turnCount + 1) * 8)}%` }]} />
      </View>

      {/* Emergency banner — stays until the session ends */}
      {emergencyBanner && (
        <View style={s.emergency} accessibilityRole="alert">
          <Ionicons name="warning" size={22} color={color.onPrimary} />
          <Text style={[t.bodyStrong, { color: color.onPrimary, flex: 1 }]}>{emergencyBanner}</Text>
        </View>
      )}

      {sending ? (
        <ThinkingState />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <ScrollView
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, justifyContent: "space-between" }}
          >
            {/* The question is the screen: large, left-aligned, nothing competing */}
            <Animated.View style={[s.questionArea, { opacity, transform: [{ translateY }] }]}>
              <Text style={s.question} accessibilityRole="header">
                {currentQ}
              </Text>
              <Text style={[t.body, { color: color.muted, marginTop: space.md }]}>
                Take your time. You can type or speak your answer.
              </Text>
            </Animated.View>

            <View style={[s.inputPanel, { paddingBottom: space.lg }]}>
              {renderInput(questionType, options, sendTurn, textInput, setTextInput, toggleRecording, isRecording, isTranscribing)}

              {isFirstQ && (
                <Pressable
                  style={({ pressed }) => [s.bodyBtn, pressed && { backgroundColor: color.primarySoft }]}
                  onPress={() => router.push("/body-map" as any)}
                  accessibilityRole="button"
                >
                  <Ionicons name="body-outline" size={22} color={color.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={t.bodyStrong}>Show where it hurts</Text>
                    <Text style={t.caption}>Tap the spot on a body diagram</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={color.faint} />
                </Pressable>
              )}

              <View style={s.privacy}>
                <Ionicons name="lock-closed-outline" size={14} color={color.faint} />
                <Text style={t.caption}>Only your doctor sees your answers.</Text>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

// ── Input dispatcher ──────────────────────────────────────────────────────────

function renderInput(
  type: QuestionType,
  options: string[],
  onSend: (t: string) => void,
  textInput: string,
  setTextInput: (v: string) => void,
  onMic: () => void,
  isRecording: boolean,
  isTranscribing: boolean,
) {
  switch (type) {
    case "yes_no":
      return <YesNoInput options={options} onSubmit={onSend} />;
    case "mcq":
      return <MCQInput options={options} onSubmit={onSend} />;
    case "scale":
      return <ScaleInput onSubmit={onSend} />;
    case "number":
      return <NumberInput onSubmit={onSend} />;
    default: {
      const inputDisabled = isRecording || isTranscribing;
      const canSend = !inputDisabled && textInput.trim().length > 0;
      let status = "";
      if (isRecording) status = "Listening. Tap stop when you're done.";
      else if (isTranscribing) status = "Turning your voice into text…";

      return (
        <View>
          {/* Voice first: the mic is the biggest control on the screen */}
          <View style={s.voiceRow}>
            <Pressable
              style={({ pressed }) => [
                s.mic,
                isRecording && s.micRecording,
                pressed && !isTranscribing && { transform: [{ scale: 0.96 }] },
              ]}
              onPress={onMic}
              disabled={isTranscribing}
              accessibilityRole="button"
              accessibilityLabel={isRecording ? "Stop recording" : "Record your answer"}
              accessibilityState={{ busy: isTranscribing }}
            >
              {isTranscribing ? (
                <ActivityIndicator color={color.onPrimary} />
              ) : (
                <Ionicons name={isRecording ? "stop" : "mic"} size={32} color={color.onPrimary} />
              )}
            </Pressable>
            <Text style={[t.body, { color: isRecording ? color.dangerText : color.muted, flex: 1 }]}>
              {status || "Tap the microphone and say your answer, or type it below."}
            </Text>
          </View>

          <View style={s.textRow}>
            <TextInput
              style={s.textInput}
              value={textInput}
              onChangeText={setTextInput}
              placeholder="Type your answer"
              placeholderTextColor={color.faint}
              multiline
              maxLength={600}
              editable={!inputDisabled}
              accessibilityLabel="Your answer"
            />
            <Pressable
              style={({ pressed }) => [s.send, !canSend && s.sendOff, pressed && canSend && { backgroundColor: color.primaryPressed }]}
              onPress={() => canSend && onSend(textInput)}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send answer"
              accessibilityState={{ disabled: !canSend }}
            >
              <Ionicons name="arrow-up" size={22} color={color.onPrimary} />
            </Pressable>
          </View>
        </View>
      );
    }
  }
}

// ── Thinking state ────────────────────────────────────────────────────────────
// One quiet, steady signal while the next question is prepared.

function ThinkingState() {
  const dots = [useRef(new Animated.Value(0.3)).current, useRef(new Animated.Value(0.3)).current, useRef(new Animated.Value(0.3)).current];

  useEffect(() => {
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 180),
          Animated.timing(d, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 420, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.delay((2 - i) * 180),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, []);

  return (
    <View style={s.thinking} accessibilityLiveRegion="polite" accessibilityLabel="Preparing your next question">
      <View style={{ flexDirection: "row", gap: space.sm }}>
        {dots.map((d, i) => (
          <Animated.View key={i} style={[s.dot, { opacity: d }]} />
        ))}
      </View>
      <Text style={[t.heading, { marginTop: space.lg }]}>Reading your answer</Text>
      <Text style={[t.body, { color: color.muted }]}>Your next question is on its way.</Text>
    </View>
  );
}

// ── Greeting ──────────────────────────────────────────────────────────────────

function GreetingScreen({ onStart, starting, insets }: { onStart: () => void; starting: boolean; insets: any }) {
  const steps = [
    { title: "Describe what's wrong", text: "In your own words, by voice or text." },
    { title: "Answer a few follow-up questions", text: "Usually 5 to 10, depending on your symptoms." },
    { title: "Your doctor gets a report", text: "They read it before your appointment." },
  ];

  return (
    <View style={s.screen}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[s.greeting, { paddingTop: insets.top + space.xl, paddingBottom: space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.greetMark}>
          <Ionicons name="mic" size={36} color={color.onPrimary} />
        </View>

        <Text style={[t.display, { fontSize: 32, lineHeight: 38, marginTop: space.xl }]} accessibilityRole="header">
          Tell us how you feel
        </Text>
        <Text style={[t.body, { color: color.inkSoft, marginTop: space.sm, fontSize: 17, lineHeight: 25 }]}>
          Before you see a doctor, answer a few questions about your symptoms. It takes about 5 minutes.
        </Text>

        {/* A real sequence, so it's numbered */}
        <View style={s.steps}>
          {steps.map((step, i) => (
            <View key={step.title} style={[s.step, i < steps.length - 1 && s.stepLine]}>
              <View style={s.stepNum}>
                <Text style={[t.bodyStrong, { color: color.navy }]}>{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={t.bodyStrong}>{step.title}</Text>
                <Text style={[t.body, { color: color.muted }]}>{step.text}</Text>
              </View>
            </View>
          ))}
        </View>

        <Button label="Start consultation" icon="mic" onPress={onStart} loading={starting} style={{ marginTop: space.xl, minHeight: 56 }} />

        <View style={[s.privacy, { marginTop: space.lg }]}>
          <Ionicons name="lock-closed-outline" size={14} color={color.faint} />
          <Text style={[t.caption, { flex: 1 }]}>Only your assigned doctor sees your answers. This is not a diagnosis.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  center: { flex: 1, backgroundColor: color.bg, alignItems: "center", justifyContent: "center", padding: space.xl },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: layout.gutter,
    paddingBottom: space.md,
    backgroundColor: color.bg,
  },
  progressTrack: { height: 3, backgroundColor: color.line },
  progressFill: { height: 3, backgroundColor: color.navy },

  emergency: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    margin: layout.gutter,
    marginBottom: 0,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.danger,
  },

  questionArea: { paddingHorizontal: layout.gutter, paddingTop: space.xl, paddingBottom: space.lg, maxWidth: layout.maxWidth },
  question: { fontFamily: font.bold, fontSize: 28, lineHeight: 36, color: color.navy, letterSpacing: -0.3 },

  inputPanel: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
    gap: space.md,
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopColor: color.line,
  },

  voiceRow: { flexDirection: "row", alignItems: "center", gap: space.lg, marginBottom: space.md },
  mic: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
    ...shadow,
  },
  micRecording: { backgroundColor: color.danger },

  textRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  textInput: {
    flex: 1,
    minHeight: 52,
    maxHeight: 140,
    paddingHorizontal: space.lg,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
  },
  send: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: color.primary, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: color.disabled },

  bodyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
  },
  privacy: { flexDirection: "row", alignItems: "center", gap: 6 },

  thinking: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl, gap: 4 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.primary },

  greeting: { paddingHorizontal: layout.gutter, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  greetMark: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  steps: {
    marginTop: space.xl,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: space.lg,
  },
  step: { flexDirection: "row", gap: space.md, paddingVertical: space.lg },
  stepLine: { borderBottomWidth: 1, borderBottomColor: color.line },
  stepNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: color.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
});
