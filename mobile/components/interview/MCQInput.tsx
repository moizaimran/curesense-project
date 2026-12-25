import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { color, font, radius, space, type } from '@/constants/theme';

interface Props {
  options: string[];
  onSubmit: (text: string) => void;
  disabled?: boolean;
  // Controlled text + voice props (wired from parent so transcript appears here)
  value: string;
  onChangeText: (v: string) => void;
  onMic: () => void;
  isRecording: boolean;
  isTranscribing: boolean;
}

export default function MCQInput({ options, onSubmit, disabled, value, onChangeText, onMic, isRecording, isTranscribing }: Props) {
  const [selected, setSelected] = useState<string | null>(null);

  function handleSubmit() {
    const text = value.trim() || selected;
    if (!text) return;
    onSubmit(text);
    setSelected(null);
    onChangeText('');
  }

  const canSubmit = !!(value.trim() || selected);
  const inputDisabled = disabled || isRecording || isTranscribing;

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

      {/* Inline text + mic/send bar — same pattern as the text question type */}
      <View style={[s.inputBar, isRecording && s.inputBarRecording]}>
        <TextInput
          style={s.inputBarText}
          value={value}
          onChangeText={onChangeText}
          placeholder={isRecording ? 'Listening…' : 'Or type or speak your answer'}
          placeholderTextColor={isRecording ? color.dangerText : color.faint}
          multiline
          maxLength={400}
          editable={!inputDisabled}
          accessibilityLabel="Your answer"
        />
        <Pressable
          style={({ pressed }) => [
            s.inputBarBtn,
            (canSubmit || isRecording) && s.inputBarBtnActive,
            isRecording && s.inputBarBtnRecord,
            pressed && { opacity: 0.82 },
          ]}
          onPress={() => { if (canSubmit) handleSubmit(); else onMic(); }}
          disabled={isTranscribing || !!disabled}
          accessibilityRole="button"
          accessibilityLabel={canSubmit ? 'Send answer' : isRecording ? 'Stop recording' : 'Record your answer by voice'}
          accessibilityState={{ busy: isTranscribing }}
        >
          {isTranscribing ? (
            <ActivityIndicator size="small" color={color.onPrimary} />
          ) : canSubmit ? (
            <Ionicons name="arrow-up" size={20} color={color.onPrimary} />
          ) : isRecording ? (
            <Ionicons name="stop" size={18} color={color.onPrimary} />
          ) : (
            <Ionicons name="mic" size={22} color={color.muted} />
          )}
        </Pressable>
      </View>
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

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: color.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.lineStrong,
    paddingLeft: space.lg,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 6,
  },
  inputBarRecording: { borderColor: color.danger },
  inputBarText: {
    flex: 1,
    minHeight: 36,
    maxHeight: 120,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    paddingTop: 6,
    paddingBottom: 6,
  },
  inputBarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputBarBtnActive: { backgroundColor: color.primary },
  inputBarBtnRecord: { backgroundColor: color.danger },
});
