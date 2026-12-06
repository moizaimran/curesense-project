// Styles for the appointment screen and its pieces.
import { StyleSheet } from "react-native";

import { color, font, layout, radius, space, type as t } from "@/constants/theme";

// ── Styles ─────────────────────────────────────────────────────────────────────

export const s = StyleSheet.create({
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

export const ui = StyleSheet.create({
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
