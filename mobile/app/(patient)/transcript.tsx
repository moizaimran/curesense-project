import * as Storage from "@/utils/storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, EmptyState, ScreenHeader } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, layout, radius, space, type as t } from "@/constants/theme";

// ── Design tokens (matches landing page) ────────────────────────────────────

// ── Types ──────────────────────────────────────────────────────────────────────

interface Turn {
  turn_number: number;
  patient_corrected: string;
  assistant_message: string;
}

interface TranscriptEntry {
  role: "ai" | "patient";
  content: string;
  turn: number;
}

const OPENING =
  "What's been bothering you lately? Please describe your main symptom or concern.";

function buildTranscript(turns: Turn[]): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  entries.push({ role: "ai", content: OPENING, turn: 0 });
  turns.forEach((t, i) => {
    entries.push({
      role: "patient",
      content: t.patient_corrected,
      turn: i + 1,
    });
    entries.push({ role: "ai", content: t.assistant_message, turn: i + 1 });
  });
  return entries;
}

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

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function TranscriptScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session_id } = useLocalSearchParams<{ session_id: string }>();

  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [meta, setMeta] = useState<{
    date: string;
    turns: number;
    status: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (session_id) fetchSession();
  }, [session_id]);

  async function fetchSession() {
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/sessions/${session_id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Could not load session");
      const session = await res.json();
      setEntries(buildTranscript(session.transcript ?? []));
      setMeta({
        date: fmtDate(session.completed_at ?? session.started_at),
        turns: session.turn_count,
        status: session.status,
      });
    } catch (e: any) {
      setError(e.message ?? "Failed to load transcript");
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <View style={[s.screen, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={color.primary} size="large" accessibilityLabel="Loading transcript" />
      </View>
    );
  }

  const completed = meta?.status === "completed";

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={s.column}>
        <ScreenHeader
          title="Consultation transcript"
          subtitle={meta?.date}
          onBack={() => router.back()}
        />
        {meta && (
          <View style={s.metaRow}>
            <View style={s.statusRow}>
              <View style={[s.statusDot, { backgroundColor: completed ? color.success : color.warning }]} />
              <Text style={[t.label, { color: completed ? color.successText : color.warningText }]}>
                {completed ? "Report ready" : "Not finished"}
              </Text>
            </View>
            <Text style={t.caption}>
              {meta.turns} question{meta.turns === 1 ? "" : "s"} answered
            </Text>
          </View>
        )}
      </View>

      {error ? (
        <View style={[s.column, { paddingHorizontal: layout.gutter }]}>
          <EmptyState icon="alert-circle-outline" title="Couldn't load the transcript" message={error} />
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={[s.list, { paddingBottom: insets.bottom + space.xxl }]}
          showsVerticalScrollIndicator={false}
          initialNumToRender={16}
          windowSize={9}
          renderItem={({ item: entry }) =>
            entry.role === "ai" ? (
              <View style={s.aiEntry} accessibilityLabel={`CureSense asked: ${entry.content}`}>
                <Text style={t.label}>CureSense asked</Text>
                <Text style={[t.body, { color: color.ink }]}>{entry.content}</Text>
              </View>
            ) : (
              <View style={s.patientEntry} accessibilityLabel={`You answered: ${entry.content}`}>
                <Text style={[t.label, { color: color.primary }]}>You answered</Text>
                <Text style={[t.body, { color: color.ink }]}>{entry.content}</Text>
              </View>
            )
          }
          ListFooterComponent={
            completed ? (
              <Button
                label="Open report"
                icon="document-text-outline"
                style={{ marginTop: space.xl }}
                onPress={() =>
                  router.replace({
                    pathname: "/report-sheet",
                    params: { session_id },
                  } as any)
                }
              />
            ) : null
          }
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: layout.gutter,
    paddingBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  list: {
    width: "100%",
    maxWidth: layout.maxWidth,
    alignSelf: "center",
    paddingHorizontal: layout.gutter,
    paddingTop: space.lg,
    gap: space.md,
  },
  aiEntry: { gap: 2, paddingRight: space.xxl },
  patientEntry: {
    gap: 2,
    marginLeft: space.xxl,
    padding: space.md,
    borderRadius: radius.md,
    borderTopRightRadius: space.xs,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryLine,
  },
});
