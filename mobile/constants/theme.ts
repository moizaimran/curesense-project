// CureSense design tokens — the single source for colour, type and spacing.
//
// Palette: identical to the web portal's "Soft Blue & Navy" theme
// (web/src/index.css). Light, calm surfaces; navy for headings; one blue for
// actions; green / amber / red only for status. Text colours meet WCAG AA
// (4.5:1) on both `bg` and `surface`.
//
// Type: Atkinson Hyperlegible Next — designed for readers with low vision, so
// characters like I / l / 1 and O / 0 can't be confused. One family, five sizes.
import { Platform, type TextStyle, type ViewStyle } from "react-native";

export const color = {
  // Surfaces
  bg: "#F5F8FC", //          slate-50  — screen background ("Mist")
  surface: "#FFFFFF", //     cards, sheets, rows
  surfaceAlt: "#EEF3F9", //  slate-100 — inputs, quiet fills
  line: "#E2E8F0", //        slate-200 — dividers, card borders
  lineStrong: "#CBD5E1", //  slate-300 — input borders

  // Text
  ink: "#0F1F33", //         slate-900 — body text
  inkSoft: "#2E4058", //     slate-700 — secondary text
  muted: "#4B5B70", //       slate-600 — labels
  faint: "#64748B", //       slate-500 — captions, timestamps (≥4.5:1)
  disabled: "#94A3B8", //    slate-400 — icons / disabled only, never body text

  // Brand
  navy: "#123B63", //        blue-900 — headings, top bands
  navyDeep: "#0C2843", //    blue-950
  primary: "#2563A6", //     blue-600 — the one action colour
  primaryPressed: "#1D4F86", // blue-700
  primarySoft: "#EAF3FB", // blue-50  — selected / tinted backgrounds
  primaryTint: "#D7E8F6", // blue-100
  primaryLine: "#B5D3EE", // blue-200
  onPrimary: "#FFFFFF",

  // Status
  success: "#16845B", //     green-600
  successText: "#126C4B", // green-700
  successSoft: "#ECF7F2", // green-50
  warning: "#B7791F", //     amber-600 — icons, dots
  warningText: "#94621A", // amber-700 — text (contrast)
  warningSoft: "#FDF6EA", // amber-50
  danger: "#C2414B", //      red-600
  dangerText: "#A1343D", //  red-700
  dangerSoft: "#FBEEEF", //  red-50
  dangerLine: "#F6D8DA", //  red-100
} as const;

export const font = {
  regular: "AtkinsonHyperlegibleNext_400Regular",
  medium: "AtkinsonHyperlegibleNext_500Medium",
  semibold: "AtkinsonHyperlegibleNext_600SemiBold",
  bold: "AtkinsonHyperlegibleNext_700Bold",
  extrabold: "AtkinsonHyperlegibleNext_800ExtraBold",
} as const;

// Five sizes, nothing below 13. Line heights ≈ 1.35–1.45 for easy reading.
export const type = {
  display: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, color: color.navy, letterSpacing: -0.3 },
  title: { fontFamily: font.bold, fontSize: 22, lineHeight: 28, color: color.navy },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 23, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: color.ink },
  bodyStrong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 22, color: color.ink },
  label: { fontFamily: font.semibold, fontSize: 13, lineHeight: 18, color: color.muted },
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: color.faint },
} satisfies Record<string, TextStyle>;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

// Radius follows hierarchy: small controls < cards < sheets.
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const layout = {
  gutter: 16,
  maxWidth: 640, // content column on tablets / large phones
  tapTarget: 44,
} as const;

// One quiet elevation for raised surfaces (cards that hold a real object).
export const shadow: ViewStyle = Platform.select<ViewStyle>({
  ios: { shadowColor: color.navy, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  android: { elevation: 1 },
  default: {},
}) as ViewStyle;

// Appointment / consultation status → label + colours (shared by every screen)
export const status: Record<string, { label: string; fg: string; dot: string; bg: string }> = {
  awaiting_payment: { label: "Awaiting payment", fg: color.warningText, dot: color.warning, bg: color.warningSoft },
  pending_admin_review: { label: "Pending review", fg: color.warningText, dot: color.warning, bg: color.warningSoft },
  confirmed: { label: "Ongoing", fg: color.successText, dot: color.success, bg: color.successSoft },
  completed: { label: "Completed", fg: color.primary, dot: color.primary, bg: color.primarySoft },
  cancelled: { label: "Cancelled", fg: color.dangerText, dot: color.danger, bg: color.dangerSoft },
  rejected: { label: "Rejected", fg: color.dangerText, dot: color.danger, bg: color.dangerSoft },
  no_show: { label: "No show", fg: color.muted, dot: color.disabled, bg: color.surfaceAlt },
};
