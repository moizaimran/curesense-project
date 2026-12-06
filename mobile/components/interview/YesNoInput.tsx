import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font, radius, space } from '@/constants/theme';

interface Props {
  onSubmit: (text: string) => void;
  options?: string[];
  disabled?: boolean;
}

// Two equal, neutral answers. No green "yes" / red "no": in a symptom
// interview neither answer is good or bad, and colour would nudge the patient.
export default function YesNoInput({ onSubmit, options, disabled }: Props) {
  const labels = [options?.[0] ?? 'Yes', options?.[1] ?? 'No'];
  return (
    <View style={s.row}>
      {labels.map((label) => (
        <Pressable
          key={label}
          style={({ pressed }) => [s.btn, pressed && !disabled && s.btnPressed, disabled && s.btnDisabled]}
          onPress={() => onSubmit(label)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!disabled }}
        >
          <Text style={s.btnText}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md },
  btn: {
    flex: 1,
    minHeight: 64,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: color.primaryLine,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: { backgroundColor: color.primarySoft, borderColor: color.primary },
  btnDisabled: { opacity: 0.4 },
  btnText: { fontFamily: font.bold, fontSize: 19, color: color.navy, textAlign: 'center' },
});
