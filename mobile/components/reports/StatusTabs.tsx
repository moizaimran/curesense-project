import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

import { color, font, layout, radius, space, type } from "@/constants/theme";
import { STATUS_TABS } from "@/utils/reportFilters";

// Horizontally scrolling segmented control with a live count per tab.
// Defaults to the Health Reports status tabs; other screens pass their own.
// A soft fade appears at whichever edge has more tabs, so it's clear the row scrolls.
export default function StatusTabs<K extends string>({
  value,
  counts,
  onChange,
  tabs = STATUS_TABS as unknown as { key: K; label: string; icon: string }[],
  fadeColor = color.bg,
}: {
  value: K;
  counts: Partial<Record<K, number>>;
  onChange: (v: K) => void;
  tabs?: { key: K; label: string; icon: string }[];
  fadeColor?: string; // the background behind the row
}) {
  const [box, setBox] = useState({ view: 0, content: 0, x: 0 });
  const moreLeft = box.x > 4;
  const moreRight = box.content - box.view - box.x > 4;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    setBox((b) => (Math.abs(b.x - x) < 2 ? b : { ...b, x }));
  };

  return (
    <View>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      accessibilityRole="tablist"
      onLayout={(e) => { const w = e.nativeEvent.layout.width; setBox((b) => ({ ...b, view: w })); }}
      onContentSizeChange={(w) => setBox((b) => ({ ...b, content: w }))}
      onScroll={onScroll}
      scrollEventThrottle={32}
    >
      {tabs.map((t) => {
        const active = value === t.key;
        const n = counts[t.key] ?? 0;
        return (
          <Pressable
            key={t.key}
            style={({ pressed }) => [s.tab, active && s.tabActive, pressed && !active && { backgroundColor: color.surfaceAlt }]}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${t.label}, ${n}`}
          >
            <Text style={[s.label, active && s.labelActive]}>{t.label}</Text>
            <Text style={[s.count, active && s.countActive]}>{n}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
      {moreLeft && (
        <LinearGradient
          pointerEvents="none"
          colors={[fadeColor, `${fadeColor}00`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[s.fade, { left: 0 }]}
        />
      )}
      {moreRight && (
        <LinearGradient
          pointerEvents="none"
          colors={[`${fadeColor}00`, fadeColor]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[s.fade, { right: 0 }]}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { gap: space.sm, paddingRight: space.xl },
  fade: { position: "absolute", top: 0, bottom: 0, width: 36 },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: layout.tapTarget,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  tabActive: { backgroundColor: color.navy, borderColor: color.navy },
  label: { ...type.body, fontFamily: font.semibold, color: color.inkSoft },
  labelActive: { color: color.onPrimary },
  count: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.muted,
    minWidth: 22,
    textAlign: "center",
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: color.surfaceAlt,
    overflow: "hidden",
  },
  countActive: { color: color.navy, backgroundColor: color.surface },
});
