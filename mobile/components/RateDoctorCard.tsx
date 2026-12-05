// Post-case "Rate your doctor" card for the patient app.
// Loads the patient's existing review (if any) and lets them submit or edit it.
import * as Storage from "@/utils/storage";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";

import { color, font, radius, space, type } from "@/constants/theme";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { API_URL } from "@/constants/api";

const COMMENT_MAX = 1000;
const LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

interface Review {
  rating: number;
  comment: string;
}

export function Stars({
  value,
  onChange,
  size = 34,
}: {
  value: number;
  onChange?: (v: number) => void;
  size?: number;
}) {
  return (
    <View style={s.starsRow} accessibilityRole={onChange ? "adjustable" : "image"} accessibilityLabel={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const icon = (
          <Ionicons
            name={n <= value ? "star" : "star-outline"}
            size={size}
            color={n <= value ? color.warning : color.disabled}
          />
        );
        return onChange ? (
          <TouchableOpacity
            key={n}
            onPress={() => onChange(n)}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`${n} star${n > 1 ? "s" : ""}`}
          >
            {icon}
          </TouchableOpacity>
        ) : (
          <View key={n}>{icon}</View>
        );
      })}
    </View>
  );
}

export default function RateDoctorCard({
  appointmentId,
  doctorName,
}: {
  appointmentId: string;
  doctorName?: string;
}) {
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState<Review | null>(null);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await Storage.getAuthToken();
        const res = await fetch(`${API_URL}/api/appointments/${appointmentId}/reviews`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.error ?? "Could not load your review");
        const mine: Review | null = data.patient_review;
        setSaved(mine);
        setRating(mine?.rating ?? 0);
        setComment(mine?.comment ?? "");
        setEditing(!mine);
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? "Could not load your review");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  async function submit() {
    if (!rating) {
      setError("Please tap a star to rate your doctor.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const token = await Storage.getAuthToken();
      const res = await fetch(`${API_URL}/api/appointments/${appointmentId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ rating, comment: comment.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save your review");
      setSaved(data.review);
      setEditing(false);
    } catch (e: any) {
      setError(e.message ?? "Could not save your review");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={s.card}>
      <View style={s.titleRow}>
        <Ionicons name="star" size={20} color={color.warning} />
        <Text style={s.title}>
          {saved && !editing ? "Your review" : `Rate ${doctorName ? `Dr. ${doctorName}` : "your doctor"}`}
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator color={color.primary} style={{ marginVertical: 12 }} />
      ) : editing ? (
        <>
          <Text style={s.sub}>How was your experience? Your review helps other patients.</Text>
          <Stars value={rating} onChange={(v) => { setRating(v); setError(""); }} />
          {rating > 0 && <Text style={s.ratingLabel}>{LABELS[rating]}</Text>}
          <TextInput
            style={s.input}
            value={comment}
            onChangeText={setComment}
            placeholder="Share a few words about your experience (optional)"
            placeholderTextColor={color.faint}
            multiline
            maxLength={COMMENT_MAX}
          />
          <Text style={s.counter}>{comment.length}/{COMMENT_MAX}</Text>
          {error ? <Text style={s.error}>{error}</Text> : null}
          <View style={s.actions}>
            {saved && (
              <TouchableOpacity
                onPress={() => {
                  setEditing(false);
                  setRating(saved.rating);
                  setComment(saved.comment ?? "");
                  setError("");
                }}
                style={s.secondaryBtn}
              >
                <Text style={s.secondaryText}>Cancel</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={submit}
              disabled={submitting}
              style={[s.primaryBtn, (submitting || !rating) && { opacity: 0.5 }]}
              activeOpacity={0.8}
            >
              {submitting ? (
                <ActivityIndicator color={color.onPrimary} size="small" />
              ) : (
                <Text style={s.primaryText}>{saved ? "Update review" : "Submit review"}</Text>
              )}
            </TouchableOpacity>
          </View>
        </>
      ) : saved ? (
        <>
          <Stars value={saved.rating} size={22} />
          {saved.comment ? <Text style={s.savedComment}>“{saved.comment}”</Text> : null}
          <TouchableOpacity onPress={() => setEditing(true)} style={{ marginTop: 8 }}>
            <Text style={s.editLink}>Edit review</Text>
          </TouchableOpacity>
        </>
      ) : (
        <Text style={s.error}>{error}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: 1,
    borderColor: color.line,
    gap: space.md,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  title: { ...type.heading, color: color.navy },
  sub: { ...type.body, color: color.muted },
  starsRow: { flexDirection: "row", gap: space.xs },
  ratingLabel: { ...type.bodyStrong, color: color.warningText },
  input: {
    minHeight: 96,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    color: color.ink,
    padding: space.md,
    fontFamily: font.regular,
    fontSize: 16,
    textAlignVertical: "top",
  },
  counter: { ...type.caption, alignSelf: "flex-end", marginTop: -space.sm },
  error: { ...type.body, color: color.dangerText },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
  primaryBtn: {
    backgroundColor: color.primary,
    borderRadius: radius.md,
    minHeight: 48,
    paddingHorizontal: space.lg,
    minWidth: 140,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { ...type.bodyStrong, color: color.onPrimary },
  secondaryBtn: { minHeight: 48, paddingHorizontal: space.md, justifyContent: "center" },
  secondaryText: { ...type.bodyStrong, color: color.primary },
  savedComment: { ...type.body, color: color.inkSoft },
  editLink: { ...type.bodyStrong, color: color.primary },
});
