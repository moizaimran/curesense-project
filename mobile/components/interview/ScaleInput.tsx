import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font, radius, space, type } from '@/constants/theme';

interface Props {
  onSubmit: (text: string) => void;
  disabled?: boolean;
}

const LABELS: Record<number, string> = {
  1: 'Very mild',
  2: 'Mild',
  3: 'Mild–moderate',
  4: 'Moderate',
  5: 'Noticeable',
  6: 'Moderate–severe',
  7: 'Severe',
  8: 'Very severe',
  9: 'Extreme',
  10: 'Worst possible',
};

// Severity uses the status colours, each readable on white. The number itself
// stays navy so it is always legible; colour only reinforces it.
function severityColor(v: number) {
  if (v <= 3) return color.success;
  if (v <= 6) return color.warning;
  return color.danger;
}

export default function ScaleInput({ onSubmit, disabled }: Props) {
  const [value, setValue] = useState(5);
  const tint = severityColor(value);

  return (
    <View style={s.wrap}>
      <View style={s.readout} accessibilityLiveRegion="polite">
        <View style={s.numberRow}>
          <Text style={s.number}>{value}</Text>
          <Text style={s.of}>/10</Text>
        </View>
        <View style={s.labelRow}>
          <View style={[s.dot, { backgroundColor: tint }]} />
          <Text style={[type.bodyStrong, { fontSize: 17 }]}>{LABELS[value]}</Text>
        </View>
      </View>

      <Slider
        testID="pain-slider"
        style={s.slider}
        minimumValue={1}
        maximumValue={10}
        step={1}
        value={value}
        onValueChange={(v) => setValue(Math.round(v))}
        minimumTrackTintColor={tint}
        maximumTrackTintColor={color.lineStrong}
        thumbTintColor={color.navy}
        disabled={disabled}
        accessibilityLabel="How strong is it, from 1 to 10"
      />
      <View style={s.ticks}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Text key={n} style={[s.tick, n === value && s.tickOn]}>{n}</Text>
        ))}
      </View>

      <Pressable
        style={({ pressed }) => [s.send, disabled && s.sendOff, pressed && !disabled && { backgroundColor: color.primaryPressed }]}
        onPress={() => onSubmit(`${value} out of 10`)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
      >
        <Text style={[type.bodyStrong, { color: color.onPrimary }]}>Send {value} out of 10</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space.sm },
  readout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  numberRow: { flexDirection: 'row', alignItems: 'flex-end' },
  number: { fontFamily: font.extrabold, fontSize: 56, lineHeight: 62, color: color.navy },
  of: { fontFamily: font.semibold, fontSize: 20, lineHeight: 34, color: color.faint, marginLeft: 2 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 12, height: 12, borderRadius: 6 },
  slider: { width: '100%', height: 44 },
  ticks: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: -4 },
  tick: { ...type.caption, width: 22, textAlign: 'center' },
  tickOn: { fontFamily: font.bold, color: color.navy },
  send: { minHeight: 52, marginTop: space.sm, borderRadius: radius.md, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: color.disabled },
});
