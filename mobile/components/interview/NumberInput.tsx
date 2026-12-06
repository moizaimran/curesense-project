import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { color, font, radius, space } from '@/constants/theme';

interface Props {
  onSubmit: (text: string) => void;
  disabled?: boolean;
}

export default function NumberInput({ onSubmit, disabled }: Props) {
  const [value, setValue] = useState('');

  function handleSubmit() {
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setValue('');
  }

  const off = !value.trim() || disabled;

  return (
    <View style={s.row}>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={(t) => setValue(t.replace(/[^0-9.]/g, ''))}
        placeholder="Enter a number"
        placeholderTextColor={color.faint}
        keyboardType="decimal-pad"
        returnKeyType="send"
        onSubmitEditing={handleSubmit}
        editable={!disabled}
      />
      <Pressable
        style={({ pressed }) => [s.send, off && s.sendOff, pressed && !off && { backgroundColor: color.primaryPressed }]}
        onPress={handleSubmit}
        disabled={!!off}
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: !!off }}
      >
        <Ionicons name="arrow-up" size={22} color={color.onPrimary} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 56,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    fontFamily: font.semibold,
    fontSize: 22,
    color: color.ink,
  },
  send: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: color.disabled },
});
