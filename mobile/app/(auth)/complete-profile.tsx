import { useRouter } from "expo-router";
import { useState } from "react";
import { useAutoError } from "@/utils/useAutoMessage";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Notice, TextField } from "@/components/ui";
import { AuthLayout } from "@/components/ui/AuthLayout";
import { API_URL } from "@/constants/api";
import { color, layout, radius, space, type } from "@/constants/theme";
import * as Storage from "@/utils/storage";

const GENDER_OPTIONS = ["Male", "Female", "Other"];

export default function CompleteProfileScreen() {
  const router = useRouter();

  const [dob, setDob]       = useState("");
  const [gender, setGender] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useAutoError();

  async function handleSave() {
    if (!dob.trim()) { setError("Date of birth is required."); return; }
    if (!gender)     { setError("Please select a gender.");    return; }

    setError("");
    setLoading(true);
    try {
      const token      = await Storage.getAuthToken();
      const patient_id = await Storage.getItemAsync("patient_id");

      const res  = await fetch(`${API_URL}/api/patients/${patient_id}`, {
        method:  "PATCH",
        headers: {
          "Content-Type":  "application/json",
          Authorization:   `Bearer ${token}`,
        },
        body: JSON.stringify({ dob, gender, profile_complete: true }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Could not save profile. Please try again.");
        return;
      }

      await Storage.setItemAsync("profile_complete", "true");
      router.replace("/(patient)/profile" as any);
    } catch {
      setError("Could not connect to the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="A little about you"
      subtitle="Your date of birth and gender help CureSense ask the right questions and help your doctor read your reports."
      icon="person-outline"
    >
      <TextField
        label="Date of birth"
        icon="calendar-outline"
        value={dob}
        onChangeText={(v) => { setDob(v); setError(""); }}
        placeholder="DD/MM/YYYY"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        autoComplete="birthdate-full"
      />

      <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Gender">
        <Text style={[type.label, { color: color.inkSoft }]}>Gender</Text>
        <View style={s.genderRow}>
          {GENDER_OPTIONS.map((g) => {
            const on = gender === g;
            return (
              <Pressable
                key={g}
                style={[s.genderBtn, on && s.genderBtnActive]}
                onPress={() => { setGender(g); setError(""); }}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[type.bodyStrong, { color: on ? color.onPrimary : color.ink }]}>{g}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {!!error && <Notice>{error}</Notice>}

      <Button label="Save and continue" onPress={handleSave} loading={loading} style={{ minHeight: 54 }} />
    </AuthLayout>
  );
}

const s = StyleSheet.create({
  genderRow: { flexDirection: "row", gap: space.sm },
  genderBtn: {
    flex: 1, minHeight: 52, borderRadius: radius.md, borderWidth: 1, borderColor: color.lineStrong,
    backgroundColor: color.surface, alignItems: "center", justifyContent: "center",
  },
  genderBtnActive: { backgroundColor: color.navy, borderColor: color.navy },
});
