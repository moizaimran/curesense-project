// Pick several items from a long list (conditions, allergies). The field shows
// what's chosen as removable chips; tapping it opens a searchable sheet.
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { color, font, layout, radius, space, type } from "@/constants/theme";

interface Props {
  label: string;
  options: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}

export function MultiSelect({ label, options, selected, onChange, placeholder }: Props) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filtered = options.filter((o) => o.toLowerCase().includes(search.toLowerCase()));

  function toggle(item: string) {
    onChange(selected.includes(item) ? selected.filter((s) => s !== item) : [...selected, item]);
  }

  function remove(item: string) {
    onChange(selected.filter((s) => s !== item));
  }

  function close() {
    setOpen(false);
    setSearch("");
  }

  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.label, { color: color.inkSoft }]}>{label}</Text>

      <Pressable
        style={({ pressed }) => [s.trigger, pressed && { borderColor: color.primary }]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected.length ? selected.join(", ") : "none selected"}`}
        accessibilityHint="Opens a list to choose from"
      >
        <View style={{ flex: 1 }}>
          {selected.length === 0 ? (
            <Text style={[type.body, { color: color.faint }]}>{placeholder ?? "Choose…"}</Text>
          ) : (
            <View style={s.chips}>
              {selected.map((item) => (
                <View key={item} style={s.chip}>
                  <Text style={s.chipText} numberOfLines={1}>{item}</Text>
                  <Pressable
                    onPress={() => remove(item)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item}`}
                  >
                    <Ionicons name="close" size={16} color={color.navy} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
        <Ionicons name="chevron-down" size={20} color={color.muted} />
      </Pressable>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <View style={[s.sheet, { paddingBottom: insets.bottom }]}>
          <View style={s.sheetHeader}>
            <Text style={[type.title, { flex: 1 }]} accessibilityRole="header">{label}</Text>
            <Pressable onPress={close} style={s.done} accessibilityRole="button">
              <Text style={[type.bodyStrong, { color: color.primary }]}>
                Done{selected.length ? ` (${selected.length})` : ""}
              </Text>
            </Pressable>
          </View>

          <View style={s.search}>
            <Ionicons name="search" size={20} color={color.faint} />
            <TextInput
              style={s.searchInput}
              placeholder="Search"
              placeholderTextColor={color.faint}
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              accessibilityLabel={`Search ${label.toLowerCase()}`}
            />
          </View>

          <FlatList
            data={filtered}
            keyExtractor={(item) => item}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: layout.gutter }}
            ItemSeparatorComponent={() => <View style={s.sep} />}
            renderItem={({ item }) => {
              const checked = selected.includes(item);
              return (
                <Pressable
                  style={(st) => [
                    s.option,
                    (st as { hovered?: boolean }).hovered && s.optionHover,
                    checked && s.optionOn,
                    st.pressed && { backgroundColor: color.primaryTint },
                  ]}
                  onPress={() => toggle(item)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                >
                  <View style={[s.checkbox, checked && s.checkboxOn]}>
                    {checked && <Ionicons name="checkmark" size={16} color={color.onPrimary} />}
                  </View>
                  <Text style={[type.body, { flex: 1 }]}>{item}</Text>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <Text style={[type.body, { color: color.muted, textAlign: "center", marginTop: space.xl }]}>
                Nothing matches "{search}"
              </Text>
            }
          />
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 52,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    maxWidth: "100%",
    paddingVertical: 6,
    paddingLeft: space.md,
    paddingRight: space.sm,
    borderRadius: radius.pill,
    backgroundColor: color.primaryTint,
  },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: color.navy, flexShrink: 1 },

  sheet: { flex: 1, backgroundColor: color.bg },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: layout.gutter,
    paddingRight: space.sm,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
    backgroundColor: color.surface,
  },
  done: { minHeight: layout.tapTarget, paddingHorizontal: space.md, justifyContent: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    margin: layout.gutter,
    paddingHorizontal: space.md,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  searchInput: { flex: 1, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 10 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "transparent",
  },
  optionHover: { backgroundColor: color.surfaceAlt },
  optionOn: { backgroundColor: color.primarySoft, borderColor: color.primaryLine },
  sep: { height: 4 }, // rows are rounded tiles now; a small gap separates them
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: { backgroundColor: color.primary, borderColor: color.primary },
});
