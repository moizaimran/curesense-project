import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { color, font, radius, type } from "@/constants/theme";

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
  const fg = mine ? color.onPrimary : color.primary; // icons and links on this bubble

  if (msg.revoked_at) {
    return (
      <View style={s.row}>
        <Ionicons name="eye-off-outline" size={13} color={mine ? color.onPrimary : color.muted} />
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
          <Ionicons name="share-social-outline" size={14} color={fg} />
          <Text style={[s.sharedLabel, { color: fg }]}>Shared scan</Text>
        </View>
      )}

      {url ? (
        <TouchableOpacity activeOpacity={0.85} onPress={() => WebBrowser.openBrowserAsync(url)} accessibilityRole="button" accessibilityLabel={isPdf ? "Open document" : "Open image"}>
          {isPdf ? (
            <View style={[s.pdf, mine && s.pdfMine]}>
              <Ionicons name="document-text-outline" size={18} color={fg} />
              <Text style={[s.pdfText, { color: fg }]}>Open document (PDF)</Text>
            </View>
          ) : (
            <Image source={{ uri: url }} style={s.image} resizeMode="contain" accessibilityLabel="Attachment" />
          )}
        </TouchableOpacity>
      ) : msg.attachment_status === "analyzing" ? (
        // Just sent: the file is stored a moment after the message is created
        <View style={s.row}>
          <ActivityIndicator size="small" color={fg} />
          <Text style={[s.note, muted]}>Uploading…</Text>
        </View>
      ) : (
        <View style={s.row}>
          <Ionicons name="image-outline" size={13} color={mine ? color.onPrimary : color.muted} />
          <Text style={[s.note, muted]}>File not available</Text>
        </View>
      )}

      {msg.attachment_status === "analyzing" && (
        <View style={s.row}>
          <ActivityIndicator size="small" color={fg} />
          <Text style={[s.note, muted]}>AI analysis in progress…</Text>
        </View>
      )}
      {msg.attachment_status === "failed" && <Text style={[s.note, muted]}>AI analysis unavailable for this file.</Text>}
      {msg.attachment_status === "analyzed" && a && (a.impression || a.summary) ? (
        <View style={[s.analysis, mine && s.analysisMine]}>
          <Text style={[s.analysisTitle, mine && { color: color.onPrimary }]}>AI analysis{a.flagged_abnormal ? ": something to discuss with your doctor" : ""}</Text>
          <Text style={[s.analysisText, mine && { color: color.onPrimary }]}>{a.impression || a.summary}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 6, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  sharedLabel: { fontFamily: font.semibold, fontSize: 13 },
  image: { width: 220, maxWidth: "100%", height: 180, borderRadius: radius.sm, backgroundColor: color.surfaceAlt },
  pdf: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12,
    borderRadius: radius.sm, backgroundColor: color.primarySoft,
  },
  pdfMine: { backgroundColor: "rgba(255,255,255,0.18)" },
  pdfText: { fontFamily: font.semibold, fontSize: 14 },
  note: { ...type.caption },
  mutedMine: { color: "rgba(255,255,255,0.85)" },
  mutedTheirs: { color: color.muted },
  analysis: { backgroundColor: color.surfaceAlt, borderRadius: radius.sm, padding: 10, gap: 2 },
  analysisMine: { backgroundColor: "rgba(255,255,255,0.18)" },
  analysisTitle: { fontFamily: font.semibold, fontSize: 13, color: color.navy },
  analysisText: { ...type.body, fontSize: 14, lineHeight: 20 },
});
