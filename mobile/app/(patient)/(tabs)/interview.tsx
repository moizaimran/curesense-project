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

// ── Voice auto-match ──────────────────────────────────────────────────────────

const _WORD_NUMS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
};

const _YES_WORDS = ["yes", "yeah", "yep", "yup", "sure", "correct", "right", "true", "definitely", "absolutely", "positive", "affirmative", "agreed", "of course"];
const _NO_WORDS  = ["no", "nope", "nah", "negative", "incorrect", "false", "never", "none", "not really", "disagree", "nada"];

function matchVoiceToOption(transcript: string, type: QuestionType, options: string[]): string | null {
  const t = transcript.toLowerCase().trim();

  if (type === "yes_no") {
    if (_YES_WORDS.some(w => t === w || t.startsWith(w + " ") || t.endsWith(" " + w)))
      return options.find(o => /^yes/i.test(o)) ?? "Yes";
    if (_NO_WORDS.some(w => t === w || t.startsWith(w + " ") || t.endsWith(" " + w)))
      return options.find(o => /^no/i.test(o)) ?? "No";
    return null;
  }

  if (type === "scale" || type === "number") {
    const digit = t.match(/\b(\d+)\b/);
    if (digit) return digit[1];
    for (const [word, num] of Object.entries(_WORD_NUMS)) {
      if (t.includes(word)) return num;
    }
    return null;
  }

  if (type === "mcq") {
    // Exact
    for (const opt of options) if (t === opt.toLowerCase()) return opt;
    // Option text found inside transcript
    for (const opt of options) if (t.includes(opt.toLowerCase())) return opt;
    // Any significant word from option found in transcript
    for (const opt of options) {
      const sig = opt.toLowerCase().split(/\s+/).filter(w => w.length > 3);
      if (sig.length > 0 && sig.some(w => t.includes(w))) return opt;
    }
    return null;
  }

  return null;
}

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
  const [sessionName, setSessionName] = useState<string | null>(null);


  const { resumeSessionId } = useLocalSearchParams<{ resumeSessionId?: string }>();

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [pendingAudioUrl, setPendingAudioUrl] = useState<string | null>(null);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  // Tracks the current session ID as a ref so async callbacks can compare
  // against it even after React state has already changed (closed-over stale value).
  const activeSessionRef = useRef<string | null>(null);
  // Incremented on every resumeSpecificSession call; lets a stale resume discard itself.
  const resumeGenRef = useRef(0);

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
    const gen = ++resumeGenRef.current;
    setStage("checking");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/sessions/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      // A newer resume call started while we were awaiting — discard this one.
      if (resumeGenRef.current !== gen) return;

      if (!res.ok) { setStage("greeting"); return; }

      const session = await res.json();

      if (resumeGenRef.current !== gen) return;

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

      activeSessionRef.current = session._id;
      setSessionId(session._id);
      setSending(false);
      setSessionName(session.session_name || null);
      setTurnCount(session.turn_count ?? 0);
      setIsFirstQ((session.turn_count ?? 0) === 0);
      setCurrentQ(lastQ);
      setQuestionType(resumedType);
      setOptions(resumedOptions);
      setTextInput("");
      setStage("question");
    } catch {
      if (resumeGenRef.current === gen) setStage("greeting");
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

      activeSessionRef.current = data._id;
      setSessionId(data._id);
      setSending(false);
      setSessionName(data.session_name || null);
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

  async function sendTurn(patientText: string, inlineAudioUrl?: string | null) {
    if (!patientText.trim() || sending || !sessionId) {
      return;
    }

    const sid = sessionId;
    const audioUrl = inlineAudioUrl ?? pendingAudioUrl;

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
          ...(audioUrl ? { voice_message_url: audioUrl } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        opacity.setValue(1);

        // 409/410: session already ended or expired; session_status "failed": report could not be generated
        const reportFailed = data.session_status === "failed";
        if (reportFailed || res.status === 409 || res.status === 410) {
          await Storage.deleteItemAsync(SESSION_KEY);
          activeSessionRef.current = null;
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

      // Discard if the user navigated to a different session while we were waiting.
      if (activeSessionRef.current !== sid) return;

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
      // Only clear the loading flag for the session that owns this call.
      // If the session changed while we were waiting, leave the new session's
      // sending state alone — it manages its own flag.
      if (activeSessionRef.current === sid) {
        setSending(false);
      }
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

        const transcribed = data.transcribedText ?? "";
        const audioUrl    = data.audioUrl ?? null;

        // For structured question types, attempt to match transcript to an option
        // and auto-submit — user just speaks "yes", "moderate", "7" etc.
        if (questionType !== "text" && transcribed) {
          const matched = matchVoiceToOption(transcribed, questionType, options);
          if (matched) {
            setPendingAudioUrl(null);
            sendTurn(matched, audioUrl);
            return;
          }
        }

        // No match (or free-text question) — populate the input field so the
        // user can review and send manually.
        setTextInput(transcribed);
        setPendingAudioUrl(audioUrl);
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
            activeSessionRef.current = null;
            setSessionId(null);
            setSessionName(null);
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
          <Text style={t.label} numberOfLines={1}>{sessionName || "Consultation"}</Text>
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
          <View style={s.emergencyAccent} />
          <View style={s.emergencyIconWrap}>
            <Ionicons name="alert-circle" size={22} color={color.dangerText} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[t.label, { color: color.dangerText, letterSpacing: 0.4 }]}>EMERGENCY ALERT</Text>
            <Text style={[t.body, { color: color.dangerText, lineHeight: 20 }]}>{emergencyBanner}</Text>
          </View>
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
  const hasTranscript = textInput.trim().length > 0 && !isRecording && !isTranscribing;

  // Inline voice bar — same visual as the text question type (inputBar + mic/send on right).
  // Used for yes_no / scale / number where the structured widget handles its own submission,
  // but voice still needs to show transcript before sending.
  const inlineVoiceBar = (
    <View style={[s.inputBar, isRecording && s.inputBarRecording]}>
      <TextInput
        key={isTranscribing ? "transcribing" : "ready"}
        style={s.inputBarText}
        value={textInput}
        onChangeText={setTextInput}
        placeholder={isRecording ? "Listening…" : "Or speak your answer"}
        placeholderTextColor={isRecording ? color.dangerText : color.faint}
        multiline
        maxLength={300}
        editable={!isRecording && !isTranscribing}
        accessibilityLabel="Your answer"
      />
      <Pressable
        style={({ pressed }) => [
          s.inputBarBtn,
          (hasTranscript || isRecording) && s.inputBarBtnActive,
          isRecording && s.inputBarBtnRecord,
          pressed && { opacity: 0.82 },
        ]}
        onPress={() => { if (hasTranscript) onSend(textInput); else onMic(); }}
        disabled={isTranscribing}
        accessibilityRole="button"
        accessibilityLabel={hasTranscript ? "Send voice answer" : isRecording ? "Stop recording" : "Record your answer by voice"}
        accessibilityState={{ busy: isTranscribing }}
      >
        {isTranscribing ? (
          <ActivityIndicator size="small" color={color.onPrimary} />
        ) : hasTranscript ? (
          <Ionicons name="arrow-up" size={20} color={color.onPrimary} />
        ) : isRecording ? (
          <Ionicons name="stop" size={18} color={color.onPrimary} />
        ) : (
          <Ionicons name="mic" size={22} color={color.muted} />
        )}
      </Pressable>
    </View>
  );

  switch (type) {
    case "yes_no":
      return <YesNoInput options={options} onSubmit={onSend} />;
    case "mcq":
      return (
        <MCQInput
          options={options}
          onSubmit={onSend}
          value={textInput}
          onChangeText={setTextInput}
          onMic={onMic}
          isRecording={isRecording}
          isTranscribing={isTranscribing}
        />
      );
    case "scale":
      return <ScaleInput onSubmit={onSend} />;
    case "number":
      return (
        <View style={{ gap: space.md }}>
          <NumberInput onSubmit={onSend} />
          {inlineVoiceBar}
        </View>
      );
    default: {
      const hasText = textInput.trim().length > 0;
      const inputDisabled = isRecording || isTranscribing;

      return (
        <View>
          {(isRecording || isTranscribing) && (
            <Text style={s.voiceStatus}>
              {isRecording ? "Listening — tap the mic to stop" : "Transcribing your voice…"}
            </Text>
          )}
          <View style={[s.inputBar, isRecording && s.inputBarRecording]}>
            <TextInput
              key={isTranscribing ? "transcribing" : "ready"}
              style={s.inputBarText}
              value={textInput}
              onChangeText={setTextInput}
              placeholder={isRecording ? "Listening…" : "Message"}
              placeholderTextColor={isRecording ? color.dangerText : color.faint}
              multiline
              maxLength={600}
              editable={!inputDisabled}
              accessibilityLabel="Your answer"
            />
            <Pressable
              style={({ pressed }) => [
                s.inputBarBtn,
                (hasText || isRecording) && s.inputBarBtnActive,
                isRecording && s.inputBarBtnRecord,
                pressed && { opacity: 0.82 },
              ]}
              onPress={() => { if (hasText) onSend(textInput); else onMic(); }}
              disabled={isTranscribing}
              accessibilityRole="button"
              accessibilityLabel={hasText ? "Send answer" : isRecording ? "Stop recording" : "Record your answer"}
              accessibilityState={{ busy: isTranscribing }}
            >
              {isTranscribing ? (
                <ActivityIndicator size="small" color={color.onPrimary} />
              ) : hasText ? (
                <Ionicons name="arrow-up" size={20} color={color.onPrimary} />
              ) : isRecording ? (
                <Ionicons name="stop" size={18} color={color.onPrimary} />
              ) : (
                <Ionicons name="mic" size={22} color={color.muted} />
              )}
            </Pressable>
          </View>
        </View>
      );
    }
  }
}

// ── Thinking state ────────────────────────────────────────────────────────────

const THINKING_MESSAGES = [
  "Reviewing your answer…",
  "Thinking through your symptoms…",
  "Preparing your next question…",
  "Analysing what you shared…",
];

function ThinkingState() {
  const dots = [
    useRef(new Animated.Value(0.25)).current,
    useRef(new Animated.Value(0.25)).current,
    useRef(new Animated.Value(0.25)).current,
  ];
  const ringScale = useRef(new Animated.Value(1)).current;
  const ringOpacity = useRef(new Animated.Value(0.6)).current;
  const iconScale = useRef(new Animated.Value(1)).current;
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    // Staggered dot wave
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(d, { toValue: 1, duration: 380, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.25, duration: 380, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.delay((2 - i) * 160),
        ]),
      ),
    );

    // Pulsing ring behind the icon
    const ringLoop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(ringScale, { toValue: 1.35, duration: 900, easing: Easing.out(Easing.ease), useNativeDriver: true }),
          Animated.timing(ringOpacity, { toValue: 0, duration: 900, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(ringScale, { toValue: 1, duration: 0, useNativeDriver: true }),
          Animated.timing(ringOpacity, { toValue: 0.5, duration: 0, useNativeDriver: true }),
        ]),
        Animated.delay(300),
      ]),
    );

    // Icon gentle heartbeat
    const iconLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(iconScale, { toValue: 1.08, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(iconScale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );

    loops.forEach((l) => l.start());
    ringLoop.start();
    iconLoop.start();

    // Cycle message text every 2.4 s
    const msgTimer = setInterval(() => {
      setMsgIndex((i) => (i + 1) % THINKING_MESSAGES.length);
    }, 2400);

    return () => {
      loops.forEach((l) => l.stop());
      ringLoop.stop();
      iconLoop.stop();
      clearInterval(msgTimer);
    };
  }, []);

  return (
    <View style={s.thinking} accessibilityLiveRegion="polite" accessibilityLabel="Preparing your next question">
      {/* Icon with pulsing ring */}
      <View style={{ alignItems: "center", justifyContent: "center", marginBottom: space.xl }}>
        <Animated.View
          style={{
            position: "absolute",
            width: 80,
            height: 80,
            borderRadius: 40,
            borderWidth: 2,
            borderColor: color.primary,
            transform: [{ scale: ringScale }],
            opacity: ringOpacity,
          }}
        />
        <Animated.View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: color.primarySoft,
            alignItems: "center",
            justifyContent: "center",
            transform: [{ scale: iconScale }],
          }}
        >
          <Ionicons name="pulse-outline" size={30} color={color.primary} />
        </Animated.View>
      </View>

      {/* Dot wave */}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {dots.map((d, i) => (
          <Animated.View
            key={i}
            style={[
              s.dot,
              {
                opacity: d,
                transform: [{ scale: Animated.add(0.7, Animated.multiply(d, 0.3)) as any }],
              },
            ]}
          />
        ))}
      </View>

      <Text style={[t.heading, { marginTop: space.lg, textAlign: "center" }]}>
        {THINKING_MESSAGES[msgIndex]}
      </Text>
      <Text style={[t.body, { color: color.muted, textAlign: "center", marginTop: space.xs ?? 4 }]}>
        This usually takes a few seconds.
      </Text>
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
    alignItems: "flex-start",
    gap: space.sm,
    margin: layout.gutter,
    marginBottom: 0,
    paddingVertical: space.md,
    paddingRight: space.lg,
    paddingLeft: 0,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerLine,
    overflow: "hidden",
  },
  emergencyAccent: {
    width: 4,
    alignSelf: "stretch",
    backgroundColor: color.danger,
    borderTopLeftRadius: radius.md,
    borderBottomLeftRadius: radius.md,
    marginRight: space.sm,
  },
  emergencyIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FCDFE1",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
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

  voiceStatus: {
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 18,
    color: color.dangerText,
    textAlign: "center",
    marginBottom: space.sm,
  },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: color.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.lineStrong,
    paddingLeft: space.lg,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 6,
  },
  inputBarRecording: { borderColor: color.danger },
  inputBarText: {
    flex: 1,
    minHeight: 36,
    maxHeight: 120,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    paddingTop: 6,
    paddingBottom: 6,
  },
  inputBarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  inputBarBtnActive: { backgroundColor: color.primary },
  inputBarBtnRecord: { backgroundColor: color.danger },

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

  thinking: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl, gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.primary },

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
