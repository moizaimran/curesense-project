import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";

export type ChatAttachmentMessage = {
  kind?: "text" | "image" | "shared_scan";
  image_upload_id?: string | null;
  attachment_url?: string | null;
  attachment_status?: "analyzing" | "analyzed" | "failed" | null;
  ai_analysis?: { impression?: string; summary?: string; flagged_abnormal?: boolean } | null;
  revoked_at?: string | null;
};

// Image or shared scan inside a chat message. Links are short-lived signed URLs.
export default function ChatAttachment({ msg, mine }: { msg: ChatAttachmentMessage; mine: boolean }) {
  const muted = mine ? s.mutedMine : s.mutedTheirs;

  if (msg.revoked_at) {
    return (
      <View style={s.row}>
        <Ionicons name="eye-off-outline" size={13} color="rgba(255,255,255,0.55)" />
        <Text style={[s.note, muted]}>{mine ? "You stopped sharing this scan." : "This scan is no longer shared."}</Text>
      </View>
    );
  }
  if (!msg.image_upload_id && !msg.attachment_url) return null;

  const url = msg.attachment_url || "";
  const isPdf = /\.pdf(\?|$)/i.test(url);
  const a = msg.ai_analysis;

  return (
    <View style={s.wrap}>
      {msg.kind === "shared_scan" && (
        <View style={s.row}>
          <Ionicons name="share-social-outline" size={12} color="#C4B5FD" />
          <Text style={s.sharedLabel}>Shared scan</Text>
        </View>
      )}

      {url ? (
        <TouchableOpacity activeOpacity={0.85} onPress={() => WebBrowser.openBrowserAsync(url)}>
          {isPdf ? (
            <View style={s.pdf}>
              <Ionicons name="document-text-outline" size={18} color="#BFDBFE" />
              <Text style={s.pdfText}>Open document (PDF)</Text>
            </View>
          ) : (
            <Image source={{ uri: url }} style={s.image} resizeMode="contain" accessibilityLabel="Attachment" />
          )}
        </TouchableOpacity>
      ) : (
        <View style={s.row}>
          <ActivityIndicator size="small" color="#93C5FD" />
          <Text style={[s.note, muted]}>Uploading image…</Text>
        </View>
      )}

      {msg.attachment_status === "analyzing" && (
        <View style={s.row}>
          <ActivityIndicator size="small" color="#93C5FD" />
          <Text style={[s.note, muted]}>AI analysis in progress…</Text>
        </View>
      )}
      {msg.attachment_status === "failed" && <Text style={[s.note, muted]}>AI analysis unavailable for this file.</Text>}
      {msg.attachment_status === "analyzed" && a && (a.impression || a.summary) ? (
        <View style={s.analysis}>
          <Text style={s.analysisTitle}>AI analysis{a.flagged_abnormal ? " · ⚠ abnormal finding flagged" : ""}</Text>
          <Text style={s.analysisText}>{a.impression || a.summary}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 6, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  sharedLabel: { color: "#C4B5FD", fontSize: 11, fontWeight: "700" },
  image: { width: 220, height: 180, borderRadius: 10, backgroundColor: "#0B1437" },
  pdf: {
    flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 10,
    borderRadius: 10, backgroundColor: "rgba(59,130,246,0.18)",
  },
  pdfText: { color: "#BFDBFE", fontSize: 12.5, fontWeight: "700" },
  note: { fontSize: 12 },
  mutedMine: { color: "rgba(255,255,255,0.75)" },
  mutedTheirs: { color: "rgba(255,255,255,0.55)" },
  analysis: { backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 8, padding: 8 },
  analysisTitle: { color: "#fff", fontSize: 11.5, fontWeight: "700", marginBottom: 2 },
  analysisText: { color: "rgba(255,255,255,0.80)", fontSize: 12, lineHeight: 17 },
});
