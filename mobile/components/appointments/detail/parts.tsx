// Small display pieces of the appointment screen (app/(patient)/appointment-detail.tsx).
import { Ionicons } from "@expo/vector-icons";
import { Image, Text, View } from "react-native";

import ChatAttachment from "@/components/ChatAttachment";
import { color } from "@/constants/theme";
import { fmtTime, type QueryMessage } from "./model";
import { ui } from "./styles";

export function Avatar({ name, photo, size }: { name?: string; photo?: string; size: number }) {
  const initial = (name || "D").replace(/^dr\.?\s*/i, "").charAt(0).toUpperCase() || "D";
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photo) return <Image source={{ uri: photo }} style={[box, ui.avatarImg]} />;
  return (
    <View style={[box, ui.avatarFallback]}>
      <Text style={[ui.avatarText, { fontSize: size * 0.42 }]}>{initial}</Text>
    </View>
  );
}

export function MessageBubble({ msg, doctorName }: { msg: QueryMessage; doctorName?: string }) {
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

// ── Sub-components ─────────────────────────────────────────────────────────────

export function DetailRow({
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
