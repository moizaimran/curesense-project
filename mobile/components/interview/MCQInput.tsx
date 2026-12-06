import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { color, font, radius, space, type } from '@/constants/theme';

interface Props {
  options: string[];
  onSubmit: (text: string) => void;
  disabled?: boolean;
}

export default function MCQInput({ options, onSubmit, disabled }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [custom, setCustom] = useState('');

  function handleSubmit() {
    const text = custom.trim() || selected;
    if (!text) return;
    onSubmit(text);
    setSelected(null);
    setCustom('');
  }

  const canSubmit = !!(custom.trim() || selected);

  return (
    <View style={s.wrap}>
      <View style={s.list} accessibilityRole="radiogroup">
        {options.slice(0, 5).map((opt) => {
          const active = selected === opt;
          return (
            <Pressable
              key={opt}
              style={({ pressed }) => [s.option, active && s.optionActive, pressed && !active && { backgroundColor: color.surfaceAlt }]}
              onPress={() => setSelected(active ? null : opt)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled: !!disabled }}
            >
              <Ionicons
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={24}
                color={active ? color.primary : color.disabled}
              />
              <Text style={[s.optionText, active && s.optionTextActive]}>{opt}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextInput
        style={s.input}
        value={custom}
        onChangeText={setCustom}
        placeholder="Or type your own answer"
        placeholderTextColor={color.faint}
        multiline
        maxLength={400}
        editable={!disabled}
      />

      <Pressable
        style={({ pressed }) => [s.send, (!canSubmit || disabled) && s.sendOff, pressed && canSubmit && { backgroundColor: color.primaryPressed }]}
        onPress={handleSubmit}
        disabled={!canSubmit || disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSubmit || !!disabled }}
      >
        <Text style={[type.bodyStrong, { color: color.onPrimary }]}>Send</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space.md },
  list: { gap: space.sm },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  optionActive: { borderColor: color.primary, backgroundColor: color.primarySoft },
  optionText: { ...type.body, fontSize: 16, flex: 1 },
  optionTextActive: { fontFamily: font.semibold, color: color.navy },
  input: {
    minHeight: 52,
    maxHeight: 120,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
  },
  send: { minHeight: 52, borderRadius: radius.md, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: color.disabled },
});
