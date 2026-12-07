// Styles for the body-map screen (app/(patient)/body-map.tsx).
import { StyleSheet } from "react-native";

import { color, font, layout, radius, space, type as t } from "@/constants/theme";

// Size of the body diagram canvas the hotspots are laid out on
export const MAP_W = 340;
export const MAP_H = 510;

export const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: color.bg },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingTop: space.sm,
    paddingBottom: space.sm,
  },
  backButtonContainer: { width: layout.tapTarget, height: layout.tapTarget, justifyContent: "center", alignItems: "center" },
  title: { ...t.title },
  subtitle: { ...t.body, color: color.muted },

  viewButtons: {
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: layout.gutter,
    paddingVertical: space.sm,
    width: "100%",
    maxWidth: layout.maxWidth,
    alignSelf: "center",
  },
  viewButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.lineStrong,
  },
  activeViewButton: { backgroundColor: color.navy, borderColor: color.navy },
  viewText: { ...t.bodyStrong, color: color.inkSoft },
  activeViewText: { color: color.onPrimary },

  scrollContent: { paddingBottom: 40 },

  bodyContainer: {
    width: "100%",
    alignItems: "center",
    backgroundColor: color.surface,
    paddingTop: 8,
    paddingBottom: 8,
    overflow: "hidden",
  },

  bodyMapLayer: { width: MAP_W, height: MAP_H, position: "relative" },
  bodyImage: {
    position: "absolute",
    width: "100%",
    height: "100%",
    left: 0,
    top: 0,
  },

  region: {
    position: "absolute",
    backgroundColor: "rgba(37, 99, 166, 0.10)",
    borderWidth: 1.5,
    borderColor: "rgba(37, 99, 166, 0.45)",
    borderRadius: 8,
    zIndex: 20,
  },
  activeRegion: {
    backgroundColor: "rgba(18, 59, 99, 0.40)",
    borderColor: color.navy,
    borderWidth: 2,
  },
  savedRegion: {
    backgroundColor: "rgba(37, 99, 166, 0.32)",
    borderColor: color.primary,
    borderWidth: 2,
  },

  // ===================== FRONT FACE (tightened) =====================
  foreheadRegion: {
    width: 30,
    height: 19,
    top: "6.10%",
    left: "50%",
    marginLeft: -15,
    borderRadius: 8,
  },
  rightEyeRegion: {
    width: 13,
    height: 8,
    top: "10.3%",
    left: "44.5%",
    borderRadius: 5,
  },
  leftEyeRegion: {
    width: 13,
    height: 8,
    top: "10.3%",
    right: "44.5%",
    borderRadius: 5,
  },
  noseRegion: {
    width: 10,
    height: 16,
    top: "10.9%",
    left: "50%",
    marginLeft: -5,
    borderRadius: 6,
  },
  rightCheekRegion: {
    width: 16,
    height: 14,
    top: "11.2%",
    left: "43%",
    borderRadius: 8,
  },
  leftCheekRegion: {
    width: 16,
    height: 14,
    top: "11.2%",
    right: "43%",
    borderRadius: 8,
  },
  mouthRegion: {
    width: 16,
    height: 8,
    top: "14.2%",
    left: "50%",
    marginLeft: -8,
    borderRadius: 5,
  },

  // ===================== FRONT NECK =====================
  neckRegion: {
    width: 38,
    height: 24,
    top: "16.5%",
    left: "50%",
    marginLeft: -19,
    borderRadius: 12,
  },

  // ===================== FRONT CHEST =====================
  rightLungRegion: {
    width: 39,
    height: 65,
    top: "21%",
    left: "38%",
    borderRadius: 18,
  },
  leftLungRegion: {
    width: 39,
    height: 65,
    top: "21%",
    right: "38%",
    borderRadius: 18,
  },
  heartRegion: {
    width: 25,
    height: 32,
    top: "23%",
    left: "50%",
    marginLeft: -10,
    borderRadius: 12,
  },

  // ===================== FRONT SHOULDERS =====================
  rightShoulderRegion: {
    width: 42,
    height: 40,
    top: "17.8%",
    left: "27%",
    borderRadius: 20,
  },
  leftShoulderRegion: {
    width: 42,
    height: 40,
    top: "17.8%",
    right: "27%",
    borderRadius: 20,
  },

  // ===================== FRONT ARMS =====================
  rightBicepsRegion: {
    width: 34,
    height: 68,
    top: "24%",
    left: "27.5%",
    borderRadius: 17,
  },
  leftBicepsRegion: {
    width: 34,
    height: 68,
    top: "24%",
    right: "27.5%",
    borderRadius: 17,
  },
  rightElbowRegion: {
    width: 25,
    height: 24,
    top: "33.5%",
    left: "29%",
    borderRadius: 12,
  },
  leftElbowRegion: {
    width: 25,
    height: 24,
    top: "33.5%",
    right: "29%",
    borderRadius: 12,
  },
  rightForearmRegion: {
    width: 30,
    height: 70,
    top: "34.5%",
    left: "26%",
    borderRadius: 16,
  },
  leftForearmRegion: {
    width: 30,
    height: 70,
    top: "34.5%",
    right: "26%",
    borderRadius: 16,
  },

  // ===================== FRONT HANDS (repositioned lower, matching where hands hang) =====================
  rightHandRegion: {
    width: 30,
    height: 42,
    top: "47%",
    left: "20%",
    borderRadius: 16,
  },
  leftHandRegion: {
    width: 30,
    height: 42,
    top: "47%",
    right: "20%",
    borderRadius: 16,
  },

  // ===================== FRONT ABDOMEN =====================
  liverRegion: {
    width: 52,
    height: 38,
    top: "29%",
    left: "38%",
    borderRadius: 18,
  },
  stomachRegion: {
    width: 40,
    height: 40,
    top: "30.5%",
    right: "40%",
    borderRadius: 18,
  },
  rightKidneyRegion: {
    width: 22,
    height: 30,
    top: "34%",
    left: "39%",
    borderRadius: 12,
  },
  leftKidneyRegion: {
    width: 22,
    height: 30,
    top: "34%",
    right: "39%",
    borderRadius: 12,
  },
  largeIntestineRegion: {
    width: 54,
    height: 24,
    top: "37%",
    left: "50%",
    marginLeft: -33,
    borderRadius: 17,
  },
  smallIntestineRegion: {
    width: 50,
    height: 50,
    top: "39.5%",
    left: "50%",
    marginLeft: -25,
    borderRadius: 22,
  },

  // ===================== FRONT PELVIS =====================
  pelvicMusclesRegion: {
    width: 39,
    height: 30,
    top: "46.5%",
    left: "53%",
    marginLeft: -26,
    borderRadius: 15,
  },

  // ===================== FRONT LEGS =====================
  rightThighRegion: {
    width: 42,
    height: 98,
    top: "47%",
    left: "34.5%",
    borderRadius: 20,
  },
  leftThighRegion: {
    width: 42,
    height: 98,
    top: "47%",
    right: "34.5%",
    borderRadius: 20,
  },
  rightKneeRegion: {
    width: 34,
    height: 30,
    top: "64%",
    left: "35.5%",
    borderRadius: 16,
  },
  leftKneeRegion: {
    width: 34,
    height: 30,
    top: "64%",
    right: "35.5%",
    borderRadius: 16,
  },
  rightCalfRegion: {
    width: 36,
    height: 84,
    top: "68%",
    left: "35.5%",
    borderRadius: 19,
  },
  leftCalfRegion: {
    width: 36,
    height: 84,
    top: "68%",
    right: "35.5%",
    borderRadius: 19,
  },

  // ===================== FRONT FEET + TOES =====================
  rightFootRegion: {
    width: 42,
    height: 24,
    top: "86%",
    left: "35%",
    borderRadius: 14,
  },
  leftFootRegion: {
    width: 42,
    height: 24,
    top: "86%",
    right: "35%",
    borderRadius: 14,
  },
  rightToesRegion: {
    width: 28,
    height: 12,
    top: "82.5%",
    left: "38%",
    borderRadius: 8,
  },
  leftToesRegion: {
    width: 24,
    height: 12,
    top: "82.5%",
    right: "38%",
    borderRadius: 8,
  },

  // ===================== BACK HEAD / NECK =====================
  backHeadRegion: {
    width: 48,
    height: 52,
    top: "5.5%",
    left: "50%",
    marginLeft: -24,
    borderRadius: 20,
  },

  // ===================== BACK MUSCLES =====================
  upperBackRegion: {
    width: 95,
    height: 72,
    top: "20.5%",
    left: "50%",
    marginLeft: -47,
    borderRadius: 25,
  },
  middleBackRegion: {
    width: 100,
    height: 85,
    top: "29%",
    left: "50%",
    marginLeft: -50,
    borderRadius: 25,
  },
  lowerBackRegion: {
    width: 90,
    height: 70,
    top: "39%",
    left: "50%",
    marginLeft: -45,
    borderRadius: 22,
  },

  // ===================== BACK GLUTES =====================
  rightGluteRegion: {
    width: 48,
    height: 60,
    top: "42%",
    left: "35%",
    borderRadius: 22,
  },
  leftGluteRegion: {
    width: 48,
    height: 60,
    top: "42%",
    right: "35%",
    borderRadius: 22,
  },

  // ===================== SYMPTOM PANEL =====================
  problemContainer: {
    width: "100%",
    maxWidth: layout.maxWidth,
    alignSelf: "center",
    paddingHorizontal: layout.gutter,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
  },
  selectedLabel: { ...t.label },
  selectedPart: { ...t.title, marginTop: 2, marginBottom: space.lg },
  sectionTitle: { ...t.heading, color: color.navy, marginBottom: 2 },
  sectionSubtitle: { ...t.caption, marginBottom: space.md },
  problemList: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginBottom: space.xl },
  problemButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.lineStrong,
  },
  selectedProblemButton: { backgroundColor: color.navy, borderColor: color.navy },
  problemText: { ...t.body, color: color.ink },
  selectedProblemText: { color: color.onPrimary, fontFamily: font.semibold },
  otherInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: color.lineStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.ink,
    marginBottom: space.xl,
    backgroundColor: color.surface,
  },
});
