// Shared building blocks for the CureSense look. Styling only — no data logic.
import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { color, font, layout, radius, space, status as statusMeta, type } from "@/constants/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

// Full-height page on the Mist background. Content sits in a centred column so
// large phones and tablets get a readable width instead of stretched rows.
export function Screen({
  children,
  style,
  topInset = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  topInset?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[ui.screen, topInset && { paddingTop: insets.top }]}>
      <View style={[ui.column, style]}>{children}</View>
    </View>
  );
}

// Page title row. `onBack` adds a back button; `right` holds one action.
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  return (
    <View style={ui.header}>
      {onBack && (
        <Pressable onPress={onBack} style={ui.headerBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={color.navy} />
        </Pressable>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={onBack ? type.title : type.display} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {!!subtitle && (
          <Text style={[type.body, { color: color.muted, marginTop: 2 }]} numberOfLines={2}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  loading,
  disabled,
  style,
  compact,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const v = BUTTON[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        ui.button,
        compact && ui.buttonCompact,
        { backgroundColor: pressed && !off ? v.pressed : v.bg, borderColor: v.border },
        off && ui.buttonOff,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={v.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={v.fg} />}
          <Text style={[type.bodyStrong, { color: v.fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const BUTTON: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border: string }> = {
  primary: { bg: color.primary, pressed: color.primaryPressed, fg: color.onPrimary, border: color.primary },
  secondary: { bg: color.surface, pressed: color.primarySoft, fg: color.primary, border: color.primaryLine },
  ghost: { bg: "transparent", pressed: color.primarySoft, fg: color.primary, border: "transparent" },
  danger: { bg: color.surface, pressed: color.dangerSoft, fg: color.dangerText, border: color.dangerLine },
};

// Status as a coloured dot + word (no pill pile-ups).
export function StatusText({ value, label }: { value: string; label?: string }) {
  const m = statusMeta[value] ?? statusMeta.no_show;
  return (
    <View style={ui.statusRow}>
      <View style={[ui.statusDot, { backgroundColor: m.dot }]} />
      <Text style={[type.label, { color: m.fg }]}>{label ?? m.label}</Text>
    </View>
  );
}

// Section heading in sentence case, with an optional count or action.
export function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={ui.sectionTitle}>
      <Text style={type.heading} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

// An empty screen is an invitation to act.
export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <View style={ui.empty}>
      <View style={ui.emptyIcon}>
        <Ionicons name={icon} size={26} color={color.primary} />
      </View>
      <Text style={[type.heading, { textAlign: "center" }]}>{title}</Text>
      {!!message && <Text style={[type.body, { color: color.muted, textAlign: "center" }]}>{message}</Text>}
      {action}
    </View>
  );
}

// Initial in a navy circle, or the photo when there is one.
export function Avatar({ name, size = 44 }: { name?: string; size?: number }) {
  const initial = (name || "?").replace(/^dr\.?\s*/i, "").trim().charAt(0).toUpperCase() || "?";
  return (
    <View style={[ui.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[type.bodyStrong, { color: color.navy, fontSize: Math.round(size * 0.4), lineHeight: Math.round(size * 0.5) }]}>
        {initial}
      </Text>
    </View>
  );
}

// Labelled text input. The label sits above the field (never only a
// placeholder), errors appear under it, and password fields get a show/hide toggle.
export function TextField({
  label,
  error,
  hint,
  icon,
  secure,
  style,
  ...input
}: TextInputProps & { label: string; error?: string; hint?: string; icon?: IconName; secure?: boolean }) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      <Text style={[type.label, { color: color.inkSoft }]}>{label}</Text>
      <View style={[ui.field, focused && ui.fieldFocused, !!error && ui.fieldError]}>
        {icon && <Ionicons name={icon} size={20} color={color.faint} />}
        <TextInput
          {...input}
          style={ui.fieldInput}
          placeholderTextColor={color.faint}
          secureTextEntry={secure && hidden}
          accessibilityLabel={label}
          accessibilityHint={error || hint}
          onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
        />
        {secure && (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={10}
            style={ui.fieldToggle}
            accessibilityRole="button"
            accessibilityLabel={hidden ? "Show password" : "Hide password"}
          >
            <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={20} color={color.muted} />
          </Pressable>
        )}
      </View>
      {!!error ? (
        <Text style={[type.caption, { color: color.dangerText }]}>{error}</Text>
      ) : hint ? (
        <Text style={type.caption}>{hint}</Text>
      ) : null}
    </View>
  );
}

// A form-level message (e.g. "Wrong email or password").
export function Notice({ tone = "danger", children }: { tone?: "danger" | "success" | "info"; children: ReactNode }) {
  const t = {
    danger: { fg: color.dangerText, bg: color.dangerSoft, line: color.dangerLine, icon: "alert-circle" as IconName },
    success: { fg: color.successText, bg: color.successSoft, line: color.successSoft, icon: "checkmark-circle" as IconName },
    info: { fg: color.navy, bg: color.primarySoft, line: color.primaryLine, icon: "information-circle" as IconName },
  }[tone];
  return (
    <View style={[ui.notice, { backgroundColor: t.bg, borderColor: t.line }]} accessibilityRole="alert">
      <Ionicons name={t.icon} size={20} color={t.fg} />
      <Text style={[type.body, { color: t.fg, flex: 1 }]}>{children}</Text>
    </View>
  );
}

export const ui = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  fieldFocused: {
    borderColor: color.primary,
    borderWidth: 2,
    paddingHorizontal: space.md - 1,
    ...(Platform.OS === "web" ? ({ boxShadow: "0 0 0 4px rgba(37, 99, 166, 0.12)" } as object) : {}),
  },
  fieldError: { borderColor: color.danger },
  // The field frame draws the focus ring, so the browser's own outline is hidden.
  fieldInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
  },
  fieldToggle: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1 },

  screen: { flex: 1, backgroundColor: color.bg },
  column: { flex: 1, width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: layout.gutter,
    paddingTop: space.md,
    paddingBottom: space.md,
  },
  headerBack: { width: layout.tapTarget, height: layout.tapTarget, marginLeft: -10, alignItems: "center", justifyContent: "center" },

  button: {
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  buttonCompact: { minHeight: layout.tapTarget, paddingHorizontal: space.md },
  buttonOff: { opacity: 0.5 },

  statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },

  sectionTitle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: space.xl,
    marginBottom: space.sm,
  },

  empty: { alignItems: "center", gap: space.sm, paddingVertical: space.xxl, paddingHorizontal: space.xl },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
    marginBottom: space.xs,
  },

  avatar: { alignItems: "center", justifyContent: "center", backgroundColor: color.primaryTint },
});
