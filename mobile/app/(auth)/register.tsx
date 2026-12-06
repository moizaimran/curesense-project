import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Notice, TextField } from "@/components/ui";
import { AuthLayout } from "@/components/ui/AuthLayout";
import { color, font, layout, radius, space, type } from "@/constants/theme";
import { MultiSelect } from "@/components/MultiSelect";
import { API_URL } from "@/constants/api";

// ── Data ──────────────────────────────────────────────────────────────────────

const COMMON_CONDITIONS = [
  "Hypertension (High Blood Pressure)",
  "Type 2 Diabetes",
  "Type 1 Diabetes",
  "Tuberculosis (TB)",
  "Asthma",
  "Coronary Heart Disease",
  "Heart Failure",
  "Hypothyroidism",
  "Hyperthyroidism",
  "Osteoarthritis",
  "Rheumatoid Arthritis",
  "Chronic Kidney Disease",
  "COPD",
  "Migraine",
  "Epilepsy / Seizure Disorder",
  "Anxiety Disorder",
  "Depression",
  "Bipolar Disorder",
  "GERD / Acid Reflux",
  "Iron-Deficiency Anemia",
  "Sickle Cell Disease",
  "Obesity",
  "Stroke (history of)",
  "Hepatitis B",
  "Hepatitis C",
  "HIV / AIDS",
  "PCOS (Polycystic Ovary Syndrome)",
  "Osteoporosis",
  "Glaucoma",
  "Psoriasis",
  "Eczema / Atopic Dermatitis",
  "Celiac Disease",
  "Irritable Bowel Syndrome (IBS)",
  "Crohn's Disease",
  "Lupus (SLE)",
  "Multiple Sclerosis",
  "Parkinson's Disease",
  "Alzheimer's / Dementia",
  "Cancer (any type)",
  "Thalassemia",
];

const COMMON_ALLERGIES = [
  "Penicillin",
  "Amoxicillin / Ampicillin",
  "Sulfa Drugs (Sulfonamides)",
  "Aspirin",
  "Ibuprofen / NSAIDs",
  "Codeine / Opioids",
  "Iodine (contrast dye)",
  "Local Anaesthetics (Lidocaine etc.)",
  "Metronidazole",
  "Cephalosporins",
  "Peanuts",
  "Tree Nuts (Almonds, Cashews, etc.)",
  "Shellfish",
  "Fish",
  "Milk / Dairy",
  "Eggs",
  "Wheat / Gluten",
  "Soy",
  "Sesame",
  "Pollen (Hay Fever)",
  "Dust Mites",
  "Pet Dander (Cats / Dogs)",
  "Mould / Fungal Spores",
  "Bee Stings / Insect Venom",
  "Latex",
  "Nickel (contact allergy)",
  "Fragrance / Perfume",
  "Chlorhexidine",
];

// ── Constants ─────────────────────────────────────────────────────────────────


const GENDER_OPTIONS = ["Male", "Female", "Other"];

const MONTHS = [
  { label: "January",   value: 1  },
  { label: "February",  value: 2  },
  { label: "March",     value: 3  },
  { label: "April",     value: 4  },
  { label: "May",       value: 5  },
  { label: "June",      value: 6  },
  { label: "July",      value: 7  },
  { label: "August",    value: 8  },
  { label: "September", value: 9  },
  { label: "October",   value: 10 },
  { label: "November",  value: 11 },
  { label: "December",  value: 12 },
];

const DAYS  = Array.from({ length: 31 }, (_, i) => i + 1);
const YEARS = Array.from({ length: 2021 - 1930 + 1 }, (_, i) => 2021 - i);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Pakistani phone number:
// 03 + 9 more digits = exactly 11 digits
const PHONE_RE = /^03\d{9}$/;

const PHONE_MAX_DIGITS = 11;

type FieldErrors = {
  name?: string;
  email?: string;
  dob?: string;
  gender?: string;
  phone?: string;
  password?: string;
  confirmPassword?: string;
};

// ── Screen ────────────────────────────────────────────────────────────────────

export default function RegisterScreen() {
  const router = useRouter();

  // Basic info
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [dobDay,   setDobDay]   = useState<number | null>(null);
  const [dobMonth, setDobMonth] = useState<number | null>(null);
  const [dobYear,  setDobYear]  = useState<number | null>(null);
  const [gender, setGender] = useState("");
  const [phone, setPhone] = useState("");

  // Medical history
  const [medInput, setMedInput] = useState("");
  const [medications, setMedications] = useState<string[]>([]);
  const [conditions, setConditions] = useState<string[]>([]);
  const [allergies, setAllergies] = useState<string[]>([]);

  // Security
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // ── Field-level validators ──────────────────────────────────────────────────

  function validateName(v: string) {
    if (!v.trim()) {
      return "Full name is required.";
    }

    return "";
  }

  function validateEmail(v: string) {
    if (!v.trim()) {
      return "Email is required.";
    }

    if (!EMAIL_RE.test(v.trim())) {
      return "Enter a valid email address (e.g. john@example.com).";
    }

    return "";
  }

  function validateDob(day: number | null, month: number | null, year: number | null) {
    if (!day || !month || !year) {
      return "Date of birth is required.";
    }
    return "";
  }

  // Strong password:
  // 8+ characters
  // 1 uppercase
  // 1 lowercase
  // 1 number
  // 1 special character
  function validatePassword(v: string) {
    if (!v) {
      return "Password is required.";
    }

    if (v.length < 8) {
      return "Password must be at least 8 characters.";
    }

    if (!/[A-Z]/.test(v)) {
      return "Password must contain at least one uppercase letter.";
    }

    if (!/[a-z]/.test(v)) {
      return "Password must contain at least one lowercase letter.";
    }

    if (!/[0-9]/.test(v)) {
      return "Password must contain at least one number.";
    }

    if (!/[!@#$%^&*(),.?":{}|<>_\-\\[\]/;'`~+=]/.test(v)) {
      return "Password must contain at least one special character.";
    }

    return "";
  }

  function validateConfirmPassword(v: string, pass: string) {
    if (!v) {
      return "Please confirm your password.";
    }

    if (v !== pass) {
      return "Passwords do not match.";
    }

    return "";
  }

  function validatePhone(v: string) {
    // Phone is optional
    if (!v.trim()) {
      return "";
    }

    if (!PHONE_RE.test(v)) {
      return "Phone number must be 11 digits and start with 03.";
    }

    return "";
  }

  // ── On-change handlers with live validation ──────────────────────────────────

  function handleNameChange(v: string) {
    setName(v);

    setFieldErrors((prev) => ({
      ...prev,
      name: validateName(v),
    }));
  }

  function handleEmailChange(v: string) {
    setEmail(v);

    setFieldErrors((prev) => ({
      ...prev,
      email: validateEmail(v),
    }));
  }

  function handleDobPartChange(
    day: number | null,
    month: number | null,
    year: number | null,
  ) {
    setFieldErrors((prev) => ({
      ...prev,
      dob: validateDob(day, month, year),
    }));
  }

  function handlePhoneChange(v: string) {
    // Remove anything that is not a number
    const digitsOnly = v.replace(/[^0-9]/g, "");

    // Maximum 11 digits
    const limitedValue = digitsOnly.slice(0, PHONE_MAX_DIGITS);

    setPhone(limitedValue);

    setFieldErrors((prev) => ({
      ...prev,
      phone: validatePhone(limitedValue),
    }));
  }

  function handlePasswordChange(v: string) {
    setPassword(v);

    setFieldErrors((prev) => ({
      ...prev,
      password: validatePassword(v),
      confirmPassword: confirmPassword
        ? validateConfirmPassword(confirmPassword, v)
        : prev.confirmPassword,
    }));
  }

  function handleConfirmPasswordChange(v: string) {
    setConfirmPassword(v);

    setFieldErrors((prev) => ({
      ...prev,
      confirmPassword: validateConfirmPassword(v, password),
    }));
  }

  function handleGenderSelect(g: string) {
    setGender(g);

    setFieldErrors((prev) => ({
      ...prev,
      gender: "",
    }));
  }

  // ── Medications ──────────────────────────────────────────────────────────────

  function addMedication() {
    const trimmed = medInput.trim();

    if (!trimmed || medications.includes(trimmed)) {
      setMedInput("");
      return;
    }

    setMedications((prev) => [...prev, trimmed]);
    setMedInput("");
  }

  function removeMedication(item: string) {
    setMedications((prev) => prev.filter((m) => m !== item));
  }

  // ── Full validation before submit ────────────────────────────────────────────

  function validateAll(): FieldErrors {
    const errs: FieldErrors = {
      name: validateName(name),
      email: validateEmail(email),
      dob: validateDob(dobDay, dobMonth, dobYear),
      gender: gender ? "" : "Please select a gender.",
      phone: validatePhone(phone),
      password: validatePassword(password),
      confirmPassword: validateConfirmPassword(confirmPassword, password),
    };

    return errs;
  }

  // ── Submit ────────────────────────────────────────────────────────────────────

  async function handleRegister() {
    const errs = validateAll();

    setFieldErrors(errs);

    const hasError = Object.values(errs).some((m) => !!m);

    if (hasError) {
      setError("");
      return;
    }

    setError("");
    setLoading(true);

    try {
      // If the user typed a medication but forgot to press "Add",
      // include it automatically during registration.
      const pendingMedication = medInput.trim();

      const finalMedications =
        pendingMedication && !medications.includes(pendingMedication)
          ? [...medications, pendingMedication]
          : medications;

      const res = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name,
          email,
          password,
          dob: `${dobYear}-${String(dobMonth!).padStart(2, "0")}-${String(dobDay!).padStart(2, "0")}`,
          gender,
          phone: phone || undefined,

          // Send all medications, including anything still typed
          // in the medication input box.
          current_medications: finalMedications,

          medical_conditions: conditions,
          allergies,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Registration failed. Please try again.");
        return;
      }

      // Navigate to email verification screen — account is not active yet
      router.push({ pathname: "/(auth)/verify-email" as any, params: { email: email.trim() } });
    } catch (e: any) {
      setError(e?.message ?? "Registration error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  const rules = [
    { ok: password.length >= 8, text: "At least 8 characters" },
    { ok: /[A-Z]/.test(password), text: "An uppercase letter" },
    { ok: /[a-z]/.test(password), text: "A lowercase letter" },
    { ok: /[0-9]/.test(password), text: "A number" },
    { ok: /[!@#$%^&*(),.?":{}|<>_\-\\[\]/;'`~+=]/.test(password), text: "A symbol, such as ! or #" },
  ];

  return (
    <AuthLayout
      title="Create your account"
      subtitle="It takes about two minutes. Fields marked optional can be filled in later."
      onBack={() => router.back()}
      footer={
        <>
          <Text style={[type.body, { color: color.muted }]}>Already have an account?</Text>
          <Pressable onPress={() => router.replace("/" as any)} accessibilityRole="link" style={s.link}>
            <Text style={[type.bodyStrong, { color: color.primary }]}>Sign in</Text>
          </Pressable>
        </>
      }
    >
      <Notice tone="info">
        Use an email address you can open now. We'll send a verification link there, and you'll need it to finish signing up.
      </Notice>

      <FormSection title="About you">
        <TextField
          label="Full name"
          value={name}
          onChangeText={handleNameChange}
          placeholder="As on your ID card"
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          error={fieldErrors.name}
        />
        <TextField
          label="Email"
          icon="mail-outline"
          value={email}
          onChangeText={handleEmailChange}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          error={fieldErrors.email}
        />
        <DobPicker
          day={dobDay}
          month={dobMonth}
          year={dobYear}
          onDayChange={(d) => { setDobDay(d); handleDobPartChange(d, dobMonth, dobYear); }}
          onMonthChange={(m) => { setDobMonth(m); handleDobPartChange(dobDay, m, dobYear); }}
          onYearChange={(y) => { setDobYear(y); handleDobPartChange(dobDay, dobMonth, y); }}
          errorText={fieldErrors.dob}
        />
        <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Gender">
          <Text style={[type.label, { color: color.inkSoft }]}>Gender</Text>
          <View style={s.segment}>
            {GENDER_OPTIONS.map((g) => {
              const on = gender === g;
              return (
                <Pressable
                  key={g}
                  style={[s.segmentBtn, on && s.segmentOn, !!fieldErrors.gender && !on && { borderColor: color.danger }]}
                  onPress={() => handleGenderSelect(g)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[type.bodyStrong, { color: on ? color.onPrimary : color.ink }]}>{g}</Text>
                </Pressable>
              );
            })}
          </View>
          {fieldErrors.gender ? <Text style={[type.caption, { color: color.dangerText }]}>{fieldErrors.gender}</Text> : null}
        </View>
        <TextField
          label="Phone (optional)"
          icon="call-outline"
          value={phone}
          onChangeText={handlePhoneChange}
          placeholder="03001234567"
          keyboardType="number-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          error={fieldErrors.phone}
        />
      </FormSection>

      <FormSection
        title="Health history (optional)"
        note="This helps CureSense ask better questions. Your doctor sees it too."
      >
        <View style={{ gap: 6 }}>
          <Text style={[type.label, { color: color.inkSoft }]}>Medicines you take now</Text>
          {medications.length > 0 && (
            <View style={s.chips}>
              {medications.map((m) => (
                <View key={m} style={s.chip}>
                  <Text style={s.chipText}>{m}</Text>
                  <Pressable onPress={() => removeMedication(m)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${m}`}>
                    <Ionicons name="close" size={16} color={color.navy} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
          <View style={s.medRow}>
            <TextInput
              style={s.medInput}
              value={medInput}
              onChangeText={setMedInput}
              placeholder="For example Metformin 500mg"
              placeholderTextColor={color.faint}
              onSubmitEditing={addMedication}
              returnKeyType="done"
              autoCorrect={false}
              accessibilityLabel="Add a medicine"
            />
            <Button label="Add" variant="secondary" compact onPress={addMedication} disabled={!medInput.trim()} />
          </View>
        </View>

        <MultiSelect
          label="Conditions you've been diagnosed with"
          options={COMMON_CONDITIONS}
          selected={conditions}
          onChange={setConditions}
          placeholder="Choose conditions"
        />
        <MultiSelect
          label="Allergies"
          options={COMMON_ALLERGIES}
          selected={allergies}
          onChange={setAllergies}
          placeholder="Choose allergies"
        />
      </FormSection>

      <FormSection title="Password">
        <TextField
          label="Password"
          icon="lock-closed-outline"
          value={password}
          onChangeText={handlePasswordChange}
          secure
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          error={fieldErrors.password}
        />
        <View style={s.rules} accessibilityLabel={`Password needs: ${rules.map((r) => `${r.text}${r.ok ? ", done" : ""}`).join("; ")}`}>
          {rules.map((r) => (
            <View key={r.text} style={s.rule}>
              <Ionicons
                name={r.ok ? "checkmark-circle" : "ellipse-outline"}
                size={18}
                color={r.ok ? color.success : color.disabled}
              />
              <Text style={[type.body, { color: r.ok ? color.successText : color.muted }]}>{r.text}</Text>
            </View>
          ))}
        </View>
        <TextField
          label="Confirm password"
          icon="lock-closed-outline"
          value={confirmPassword}
          onChangeText={handleConfirmPasswordChange}
          secure
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          error={fieldErrors.confirmPassword}
        />
      </FormSection>

      {error ? <Notice>{error}</Notice> : null}

      <Button label="Create account" onPress={handleRegister} loading={loading} style={{ minHeight: 54 }} />

      <Text style={[type.caption, { textAlign: "center" }]}>
        CureSense gives information, not a diagnosis. It doesn't replace advice from your doctor.
      </Text>
    </AuthLayout>
  );
}

// ── DobPicker ─────────────────────────────────────────────────────────────────

type DobColumn = "day" | "month" | "year";

function DobPicker({
  day, month, year,
  onDayChange, onMonthChange, onYearChange,
  errorText,
}: {
  day: number | null;
  month: number | null;
  year: number | null;
  onDayChange: (v: number) => void;
  onMonthChange: (v: number) => void;
  onYearChange: (v: number) => void;
  errorText?: string;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState<DobColumn | null>(null);

  const columns: { key: DobColumn; label: string; value: string | null; flex: number }[] = [
    { key: "day", label: "Day", value: day ? String(day) : null, flex: 1 },
    { key: "month", label: "Month", value: month ? MONTHS[month - 1].label : null, flex: 1.8 },
    { key: "year", label: "Year", value: year ? String(year) : null, flex: 1.2 },
  ];

  const sheet = open
    ? open === "day"
      ? { title: "Day", items: DAYS.map((d) => ({ label: String(d), value: d })), current: day, onSelect: onDayChange }
      : open === "month"
        ? { title: "Month", items: MONTHS, current: month, onSelect: onMonthChange }
        : { title: "Year", items: YEARS.map((y) => ({ label: String(y), value: y })), current: year, onSelect: onYearChange }
    : null;

  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.label, { color: color.inkSoft }]}>Date of birth</Text>
      <View style={sd.row}>
        {columns.map((c) => (
          <Pressable
            key={c.key}
            style={[sd.btn, { flex: c.flex }, !!errorText && !c.value && { borderColor: color.danger }]}
            onPress={() => setOpen(c.key)}
            accessibilityRole="button"
            accessibilityLabel={`${c.label} of birth: ${c.value ?? "not chosen"}`}
          >
            <Text style={[type.body, { color: c.value ? color.ink : color.faint, flex: 1 }]} numberOfLines={1}>
              {c.value ?? c.label}
            </Text>
            <Ionicons name="chevron-down" size={18} color={color.muted} />
          </Pressable>
        ))}
      </View>
      {errorText ? <Text style={[type.caption, { color: color.dangerText }]}>{errorText}</Text> : null}

      <Modal visible={!!sheet} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(null)}>
        {sheet && (
          <View style={[sd.sheet, { paddingBottom: insets.bottom }]}>
            <View style={sd.sheetHeader}>
              <Text style={[type.title, { flex: 1 }]} accessibilityRole="header">{sheet.title}</Text>
              <Pressable onPress={() => setOpen(null)} style={sd.close} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={24} color={color.navy} />
              </Pressable>
            </View>
            <FlatList
              data={sheet.items}
              keyExtractor={(item) => String(item.value)}
              initialScrollIndex={Math.max(0, sheet.items.findIndex((i) => i.value === sheet.current))}
              getItemLayout={(_, index) => ({ length: 53, offset: 53 * index, index })}
              contentContainerStyle={{ paddingHorizontal: layout.gutter }}
              renderItem={({ item }) => {
                const selected = item.value === sheet.current;
                return (
                  <Pressable
                    style={(st) => [
                      sd.option,
                      (st as { hovered?: boolean }).hovered && sd.optionHover,
                      selected && sd.optionOn,
                      st.pressed && { backgroundColor: color.primaryTint },
                    ]}
                    onPress={() => { sheet.onSelect(item.value); setOpen(null); }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                  >
                    <Text style={[selected ? type.bodyStrong : type.body, { flex: 1, color: selected ? color.primary : color.ink }]}>
                      {item.label}
                    </Text>
                    {selected && <Ionicons name="checkmark" size={20} color={color.primary} />}
                  </Pressable>
                );
              }}
            />
          </View>
        )}
      </Modal>
    </View>
  );
}

const sd = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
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
  close: { width: layout.tapTarget, height: layout.tapTarget, alignItems: "center", justifyContent: "center" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    height: 52,
    marginTop: 4,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "transparent",
  },
  optionHover: { backgroundColor: color.surfaceAlt },
  optionOn: { backgroundColor: color.primarySoft, borderColor: color.primaryLine },
});

// ── FormSection ───────────────────────────────────────────────────────────────

function FormSection({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm, marginTop: space.sm }}>
      <Text style={[type.heading, { color: color.navy }]} accessibilityRole="header">{title}</Text>
      {!!note && <Text style={type.caption}>{note}</Text>}
      <View style={s.card}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.lg,
  },
  link: { minHeight: layout.tapTarget, justifyContent: "center" },
  segment: { flexDirection: "row", gap: space.sm },
  segmentBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentOn: { backgroundColor: color.navy, borderColor: color.navy },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingVertical: 6,
    paddingLeft: space.md,
    paddingRight: space.sm,
    borderRadius: radius.pill,
    backgroundColor: color.primaryTint,
  },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: color.navy },
  medRow: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  medInput: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
  },
  rules: { gap: space.xs, marginTop: -space.sm },
  rule: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
