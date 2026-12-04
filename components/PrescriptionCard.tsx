import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import PdfButton from "@/components/PdfButton";
import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

type Item = {
  medicine: string; strength?: string; form?: string; dose?: string;
  timing?: string; duration?: string; instructions?: string;
};
type Prescription = {
  _id: string; rx_number: string; version: number; issued_at: string;
  diagnosis?: string; items: Item[]; advice?: string; tests?: string[]; follow_up_date?: string | null;
};

const TIMING: Record<string, string> = {
  after_meal: "after meals", before_meal: "before meals", with_meal: "with meals",
  empty_stomach: "on an empty stomach", bedtime: "at bedtime", as_needed: "when required",
};

function fmtDate(iso?: string | null) {
  return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
}

// The doctor's current prescription for an appointment, with a PDF download.
// Renders nothing until a prescription has been issued.
export default function PrescriptionCard({ appointmentId }: { appointmentId: string }) {
  const [rx, setRx] = useState<Prescription | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await Storage.getAuthToken();
        const res = await fetch(`${API_URL}/api/appointments/${appointmentId}/prescription`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setRx(data.prescription ?? null);
      } catch {
        // No prescription shown when offline; the rest of the screen still works
      }
    })();
    return () => { cancelled = true; };
  }, [appointmentId]);

  if (!rx) return null;

  return (
    <View style={s.card}>
      <View style={s.header}>
        <Ionicons name="medkit-outline" size={16} color="#34D399" />
        <Text style={s.title}>Prescription</Text>
        <Text style={s.meta}>{rx.rx_number}{rx.version > 1 ? ` · v${rx.version}` : ""} · {fmtDate(rx.issued_at)}</Text>
      </View>

      {!!rx.diagnosis && (
        <>
          <Text style={s.label}>Diagnosis</Text>
          <Text style={s.text}>{rx.diagnosis}</Text>
        </>
      )}

      <Text style={s.label}>Medicines</Text>
      {rx.items.map((item, i) => (
        <View key={i} style={s.item}>
          <Text style={s.medicine}>
            {i + 1}. {item.medicine}{item.strength ? ` ${item.strength}` : ""}{item.form ? `  (${item.form})` : ""}
          </Text>
          <Text style={s.text}>
            {[item.dose, item.timing ? TIMING[item.timing] : "", item.duration ? `for ${item.duration}` : ""].filter(Boolean).join(" · ")}
          </Text>
          {!!item.instructions && <Text style={s.note}>{item.instructions}</Text>}
        </View>
      ))}
      {rx.items.some((i) => /^\s*[\d½¼.]+\s*\+/.test(i.dose ?? "")) && (
        <Text style={s.note}>Dose: morning + afternoon + night (1+0+1 = morning and night).</Text>
      )}

      {!!rx.advice && (
        <>
          <Text style={s.label}>Advice</Text>
          <Text style={s.text}>{rx.advice}</Text>
        </>
      )}
      {!!rx.follow_up_date && (
        <>
          <Text style={s.label}>Follow-up</Text>
          <Text style={s.text}>{fmtDate(rx.follow_up_date)}</Text>
        </>
      )}

      <PdfButton path={`/api/prescriptions/${rx._id}/pdf`} label="Download prescription (PDF)" />
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: "rgba(52,211,153,0.07)",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "rgba(52,211,153,0.25)",
    gap: 6,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 7, flexWrap: "wrap" },
  title: { color: "#34D399", fontSize: 14, fontWeight: "800" },
  meta: { color: "rgba(255,255,255,0.40)", fontSize: 11, marginLeft: "auto" },
  label: {
    color: "rgba(255,255,255,0.40)", fontSize: 11, fontWeight: "700",
    textTransform: "uppercase", letterSpacing: 0.8, marginTop: 6,
  },
  text: { color: "rgba(255,255,255,0.78)", fontSize: 13, lineHeight: 20 },
  item: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.06)" },
  medicine: { color: "#fff", fontSize: 14, fontWeight: "700" },
  note: { color: "rgba(255,255,255,0.50)", fontSize: 12, lineHeight: 18 },
});
