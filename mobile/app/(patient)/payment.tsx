// =============================================================================
// Patient checkout — pay the consultation fee in advance.
//   · Card only (Visa / Mastercard): confirmed by the payment gateway
//     (sandbox: test cards only). Mobile wallets are not accepted.
// All fees go to the CureSense admin account, never to the doctor directly.
// =============================================================================
import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useAutoError } from "@/utils/useAutoMessage";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Notice, ScreenHeader, TextField } from "@/components/ui";
import { API_URL } from "@/constants/api";
import { color, font, layout, radius, space, type as t } from "@/constants/theme";
import { formatExpiry, formatPKR, groupCardNumber, luhnValid } from "@/utils/payment";

interface Payment {
  required: boolean;
  amount: number;
  currency: string;
  status: string;
  method: "card" | null;
  due_by: string | null;
  card_brand?: string;
  card_last4?: string;
}

interface Accounts {
  card: { enabled: boolean; sandbox: boolean };
}

const TEST_CARDS = [
  { number: "4242 4242 4242 4242", note: "Visa · succeeds" },
  { number: "5555 5555 5555 4444", note: "Mastercard · succeeds" },
  { number: "4000 0000 0000 0002", note: "Visa · declined" },
];

function minutesLeft(due: string | null) {
  if (!due) return null;
  return Math.max(0, Math.ceil((new Date(due).getTime() - Date.now()) / 60000));
}

async function authedFetch(path: string, init: RequestInit = {}) {
  const token = await Storage.getAuthToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

export default function PaymentScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { appointment_id, doctor_name } = useLocalSearchParams<{ appointment_id: string; doctor_name?: string }>();

  const [payment, setPayment] = useState<Payment | null>(null);
  const [accounts, setAccounts] = useState<Accounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useAutoError();
  const [done, setDone] = useState<Payment | null>(null);
  // true after the Safepay browser is opened — user returns and can refresh status
  const [safepayPending, setSafepayPending] = useState(false);

  // Card fields (never stored on the device; sent once to the gateway)
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [cardName, setCardName] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([authedFetch(`/api/appointments/${appointment_id}`), authedFetch("/api/payments/accounts")])
      .then(([appt, acc]) => {
        if (cancelled) return;
        setPayment(appt.payment ?? null);
        setAccounts(acc);
      })
      .catch((e) => !cancelled && setLoadError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [appointment_id]);

  const canPay = payment?.status === "unpaid";

  function goToAppointment() {
    router.replace({ pathname: "/(patient)/appointment-detail", params: { appointment_id, from_payment: "1" } } as any);
  }

  async function submitSafepay() {
    setError("");
    setSubmitting(true);
    try {
      const { checkout_url } = await authedFetch(
        `/api/appointments/${appointment_id}/payment/safepay`,
        { method: "POST", body: JSON.stringify({}) }
      );
      await Linking.openURL(checkout_url);
      setSafepayPending(true);
    } catch (e: any) {
      setError(e.message ?? "Could not start payment");
    } finally {
      setSubmitting(false);
    }
  }

  async function checkSafepayStatus() {
    setError("");
    setSubmitting(true);
    try {
      const result = await authedFetch(
        `/api/appointments/${appointment_id}/payment/safepay/status`
      );
      const p = result.payment as Payment;
      if (p.status === "paid" || p.status === "verified") {
        setDone(p);
      } else {
        setError("Payment not confirmed yet. Please wait a moment and try again.");
      }
    } catch (e: any) {
      setError(e.message ?? "Could not fetch payment status");
    } finally {
      setSubmitting(false);
    }
  }

  async function submit() {
    setError("");
    const digits = cardNumber.replace(/\s/g, "");
    const [mm, yy] = expiry.split("/");
    if (!luhnValid(digits)) return setError("Please check the card number.");
    if (!mm || !yy || Number(mm) < 1 || Number(mm) > 12 || yy.length !== 2) return setError("Enter the expiry as MM/YY.");
    if (!/^\d{3,4}$/.test(cvc)) return setError("CVC must be 3 or 4 digits.");
    if (!cardName.trim()) return setError("Enter the name on the card.");

    setSubmitting(true);
    try {
      const data = await authedFetch(`/api/appointments/${appointment_id}/payment/card`, {
        method: "POST",
        body: JSON.stringify({
          card_number: digits,
          exp_month: Number(mm),
          exp_year: Number(yy),
          cvc,
          name_on_card: cardName.trim(),
        }),
      });
      // Clear card details from memory as soon as the gateway has answered
      setCardNumber("");
      setCvc("");
      setDone(data.payment);
    } catch (e: any) {
      setError(e.message ?? "Payment failed");
    } finally {
      setSubmitting(false);
    }
  }

  const mins = minutesLeft(payment?.due_by ?? null);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.column}>
          <ScreenHeader
            title="Payment"
            subtitle={doctor_name ? `Consultation with Dr. ${doctor_name}` : undefined}
            onBack={done ? goToAppointment : () => router.back()}
          />
        </View>

        <ScrollView contentContainerStyle={[s.container, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
          {loading ? (
            <ActivityIndicator color={color.primary} style={{ marginTop: 40 }} accessibilityLabel="Loading payment" />
          ) : loadError ? (
            <Notice tone="danger">{loadError}</Notice>
          ) : done ? (
            <View style={[s.card, { alignItems: "center" }]}>
              <View style={[s.bigIcon, { backgroundColor: done.status === "paid" ? color.successSoft : color.primarySoft }]}>
                <Ionicons
                  name={done.status === "paid" ? "checkmark" : "time-outline"}
                  size={36}
                  color={done.status === "paid" ? color.success : color.primary}
                />
              </View>
              <Text style={[t.title, { textAlign: "center" }]} accessibilityRole="header">
                {done.status === "paid" ? "Payment successful" : "Payment submitted"}
              </Text>
              <Text style={[t.body, { color: color.inkSoft, textAlign: "center" }]}>
                {`${formatPKR(done.amount)} paid with ${done.card_brand} ending ${done.card_last4}. An admin will now review and confirm your appointment.`}
              </Text>
              <Button label="View appointment" onPress={goToAppointment} style={{ alignSelf: "stretch" }} />
            </View>
          ) : !payment?.required ? (
            <View style={s.card}>
              <Text style={t.body}>No payment is needed for this appointment.</Text>
              <Button label="View appointment" onPress={goToAppointment} />
            </View>
          ) : !canPay ? (
            <View style={s.card}>
              <Text style={t.body}>
                {payment.status === "paid" || payment.status === "verified"
                  ? "This appointment has already been paid."
                  : "This appointment can no longer be paid. Please book again."}
              </Text>
              <Button label="View appointment" onPress={goToAppointment} />
            </View>
          ) : (
            <>
              {/* Amount */}
              <View style={s.card}>
                <Text style={t.label}>Consultation fee</Text>
                <Text style={s.amount}>{formatPKR(payment.amount)}</Text>
                <Text style={t.caption}>Paid to CureSense. Refunded if the appointment is not approved.</Text>
                {mins !== null && (
                  <View style={s.holdRow}>
                    <Ionicons name="time-outline" size={18} color={mins <= 5 ? color.danger : color.warning} />
                    <Text style={[t.label, { color: mins <= 5 ? color.dangerText : color.warningText }]}>
                      Slot held for {mins} more minute{mins === 1 ? "" : "s"}
                    </Text>
                  </View>
                )}
              </View>

              {accounts?.card.sandbox ? (
                  // ── Sandbox test card form (dev only) ───────────────────────
                  <View style={s.card}>
                    <View style={s.sandbox}>
                      <Text style={[t.bodyStrong, { color: color.warningText }]}>Test mode: no real money is charged</Text>
                      <Text style={t.caption}>Tap a test card to fill it in. Any future expiry and any CVC work.</Text>
                      {TEST_CARDS.map((c) => (
                        <Pressable
                          key={c.number}
                          style={s.testCard}
                          accessibilityRole="button"
                          accessibilityLabel={`Use test card ${c.number}, ${c.note}`}
                          onPress={() => {
                            setCardNumber(c.number);
                            if (!expiry) setExpiry("12/30");
                            if (!cvc) setCvc("123");
                          }}
                        >
                          <Text style={[t.bodyStrong, { color: color.primary }]}>{c.number}</Text>
                          <Text style={t.caption}>{c.note.replace(" · ", ", ")}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextField label="Card number" value={cardNumber} onChangeText={(v) => setCardNumber(groupCardNumber(v))}
                      placeholder="1234 5678 9012 3456" keyboardType="number-pad" autoComplete="cc-number" maxLength={23} />
                    <View style={{ flexDirection: "row", gap: space.md }}>
                      <TextField style={{ flex: 1 }} label="Expiry (MM/YY)" value={expiry} onChangeText={(v) => setExpiry(formatExpiry(v))}
                        placeholder="MM/YY" keyboardType="number-pad" maxLength={5} />
                      <TextField style={{ flex: 1 }} label="CVC" value={cvc} onChangeText={(v) => setCvc(v.replace(/\D/g, "").slice(0, 4))}
                        placeholder="123" keyboardType="number-pad" secure maxLength={4} />
                    </View>
                    <TextField label="Name on card" value={cardName} onChangeText={setCardName}
                      placeholder="As printed on the card" autoCapitalize="words" />
                  </View>
                ) : safepayPending ? (
                  // ── Safepay: waiting for confirmation ──────────────────────
                  <View style={[s.card, { alignItems: "center" }]}>
                    <View style={[s.bigIcon, { backgroundColor: color.primarySoft }]}>
                      <Ionicons name="time-outline" size={36} color={color.primary} />
                    </View>
                    <Text style={[t.title, { textAlign: "center" }]}>Waiting for payment</Text>
                    <Text style={[t.body, { color: color.inkSoft, textAlign: "center" }]}>
                      Complete the payment in the browser. When you're done, come back and check the status.
                    </Text>
                    <Button
                      label="Check payment status"
                      icon="refresh"
                      onPress={checkSafepayStatus}
                      loading={submitting}
                      style={{ alignSelf: "stretch" }}
                    />
                  </View>
                ) : (
                  // ── Safepay hosted checkout button ─────────────────────────
                  <View style={s.card}>
                    <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
                      <Ionicons name="shield-checkmark" size={22} color={color.success} />
                      <Text style={[t.body, { flex: 1 }]}>
                        You'll go to Safepay's secure checkout to enter your Visa or Mastercard details.
                      </Text>
                    </View>
                    <Text style={t.caption}>
                      You enter your card details on Safepay's page. CureSense never sees them.
                    </Text>
                  </View>
                )}

              {error ? <Notice tone="danger">{error}</Notice> : null}

              {!safepayPending && (
                <Button
                  icon="lock-closed"
                  loading={submitting}
                  onPress={accounts?.card.sandbox ? submit : submitSafepay}
                  label={accounts?.card.sandbox ? `Pay ${formatPKR(payment.amount)}` : `Pay ${formatPKR(payment.amount)} with Safepay`}
                />
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  column: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center" },
  container: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", paddingHorizontal: layout.gutter, gap: space.lg },
  card: {
    backgroundColor: color.surface, borderRadius: radius.lg, padding: space.lg,
    borderWidth: 1, borderColor: color.line, gap: space.md,
  },
  bigIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  amount: { fontFamily: font.bold, fontSize: 34, lineHeight: 40, color: color.navy },
  holdRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  sandbox: {
    backgroundColor: color.warningSoft, borderColor: color.warning, borderWidth: 1,
    borderRadius: radius.md, padding: space.md, gap: space.xs,
  },
  testCard: { minHeight: layout.tapTarget, justifyContent: "center" },
});
