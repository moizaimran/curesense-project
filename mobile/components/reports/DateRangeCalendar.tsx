// Small month calendar for picking a date range — works on web and mobile
// with no extra dependency. Tap a start day, then an end day. Future days
// are disabled. Dates are plain YYYY-MM-DD strings (Pakistan calendar).
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { addMonths, monthGrid, monthTitle, prettyDate } from "@/utils/calendar";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export default function DateRangeCalendar({
  from,
  to,
  today,
  onChange,
  allowFuture = false,
}: {
  from: string;
  to: string;
  today: string; // YYYY-MM-DD — highlighted; also the last selectable day unless allowFuture
  onChange: (range: { from: string; to: string }) => void;
  allowFuture?: boolean;
}) {
  const [month, setMonth] = useState((to || from || today).slice(0, 7)); // YYYY-MM shown
  const cells = monthGrid(month);
  const canGoNext = allowFuture || month < today.slice(0, 7);

  function pick(day: string) {
    // first tap (or a new range): start; second tap: end (swapped if earlier)
    if (!from || (from && to)) return onChange({ from: day, to: "" });
    if (day < from) return onChange({ from: day, to: from });
    onChange({ from, to: day });
  }

  const hint = !from
    ? "Tap the first day"
    : !to
      ? `From ${prettyDate(from)} — now tap the last day`
      : `${prettyDate(from)} – ${prettyDate(to)}`;

  return (
    <View style={s.box}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => setMonth(addMonths(month, -1))} style={s.nav} accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={18} color="#93C5FD" />
        </TouchableOpacity>
        <Text style={s.title}>{monthTitle(month)}</Text>
        <TouchableOpacity
          onPress={() => canGoNext && setMonth(addMonths(month, 1))}
          style={[s.nav, !canGoNext && { opacity: 0.3 }]}
          disabled={!canGoNext}
          accessibilityLabel="Next month"
        >
          <Ionicons name="chevron-forward" size={18} color="#93C5FD" />
        </TouchableOpacity>
      </View>

      <View style={s.week}>
        {WEEKDAYS.map((d) => <Text key={d} style={s.weekday}>{d}</Text>)}
      </View>

      <View style={s.grid}>
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={s.cell} />;
          const future = !allowFuture && day > today;
          const end = to || from;
          const isEdge = day === from || day === to;
          const inRange = from && end && day > from && day < end;
          return (
            <TouchableOpacity
              key={day}
              style={s.cell}
              disabled={future}
              onPress={() => pick(day)}
              accessibilityRole="button"
              accessibilityLabel={prettyDate(day)}
              accessibilityState={{ selected: isEdge, disabled: future }}
            >
              <View style={[s.day, inRange && s.dayInRange, isEdge && s.dayEdge]}>
                <Text style={[s.dayText, future && s.dayFuture, isEdge && s.dayTextEdge, day === today && !isEdge && s.dayToday]}>
                  {Number(day.slice(8))}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={s.hint}>{hint}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    marginTop: 10, padding: 12, borderRadius: 16, borderWidth: 1,
    borderColor: "rgba(96,165,250,0.18)", backgroundColor: "rgba(255,255,255,0.035)",
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  nav: {
    width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(37,99,235,0.15)",
  },
  title: { color: "#fff", fontSize: 14, fontWeight: "800" },
  week: { flexDirection: "row" },
  weekday: { width: `${100 / 7}%`, textAlign: "center", color: "rgba(255,255,255,0.4)", fontSize: 11, fontWeight: "700", paddingVertical: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2 },
  day: { flex: 1, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  dayInRange: { backgroundColor: "rgba(37,99,235,0.25)" },
  dayEdge: { backgroundColor: "#2563EB" },
  dayText: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "600" },
  dayTextEdge: { color: "#fff", fontWeight: "800" },
  dayFuture: { color: "rgba(255,255,255,0.18)" },
  dayToday: { color: "#60A5FA", fontWeight: "900" },
  hint: { color: "rgba(255,255,255,0.55)", fontSize: 12, textAlign: "center", marginTop: 8 },
});
