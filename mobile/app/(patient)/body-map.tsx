import { router } from "expo-router";
import { bodyMapStore } from "@/utils/bodyMapStore";
import { useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/ui";
import { color, layout } from "@/constants/theme";
import { MAP_H, MAP_W, styles } from "@/components/bodyMap/styles";

// The diagram's hotspots are laid out on a 340 x 510 canvas; on narrow phones
// the whole canvas is scaled down so nothing is cut off.

type ViewMode = "front" | "back";

type SelectedProblems = {
  [bodyPart: string]: string[];
};

type OtherProblems = {
  [bodyPart: string]: string;
};

export default function BodyMapScreen() {
  const { width: screenW } = useWindowDimensions();
  const mapScale = Math.min(1, (Math.min(screenW, layout.maxWidth) - layout.gutter * 2 - 2) / MAP_W);
  const [view, setView] = useState<ViewMode>("front");
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [selectedProblems, setSelectedProblems] = useState<SelectedProblems>(
    {},
  );
  const [otherProblems, setOtherProblems] = useState<OtherProblems>({});

  const problems: { [bodyPart: string]: string[] } = {
    Forehead: [
      "Headache",
      "Pressure",
      "Pain",
      "Tenderness",
      "Swelling",
      "Numbness",
    ],
    "Right Eye": [
      "Eye pain",
      "Blurred vision",
      "Redness",
      "Swelling",
      "Itching",
      "Sensitivity to light",
    ],
    "Left Eye": [
      "Eye pain",
      "Blurred vision",
      "Redness",
      "Swelling",
      "Itching",
      "Sensitivity to light",
    ],
    Nose: [
      "Nose pain",
      "Congestion",
      "Runny nose",
      "Bleeding",
      "Swelling",
      "Pressure",
    ],
    "Right Cheek": [
      "Cheek pain",
      "Swelling",
      "Tenderness",
      "Numbness",
      "Pressure",
    ],
    "Left Cheek": [
      "Cheek pain",
      "Swelling",
      "Tenderness",
      "Numbness",
      "Pressure",
    ],
    Mouth: [
      "Mouth pain",
      "Sores",
      "Swelling",
      "Dryness",
      "Burning",
      "Numbness",
    ],
    Jaw: [
      "Jaw pain",
      "Stiffness",
      "Swelling",
      "Clicking",
      "Difficulty opening mouth",
    ],

    Neck: ["Neck pain", "Stiffness", "Swelling", "Numbness", "Tingling"],

    Chest: [
      "Chest pain",
      "Tightness",
      "Pressure",
      "Burning",
      "Difficulty breathing",
      "Palpitations",
    ],
    "Right Lung": [
      "Pain",
      "Difficulty breathing",
      "Tightness",
      "Cough",
      "Pressure",
    ],
    "Left Lung": [
      "Pain",
      "Difficulty breathing",
      "Tightness",
      "Cough",
      "Pressure",
    ],
    Heart: [
      "Chest pain",
      "Pressure",
      "Palpitations",
      "Tightness",
      "Shortness of breath",
    ],

    "Right Shoulder": [
      "Shoulder pain",
      "Stiffness",
      "Weakness",
      "Swelling",
      "Limited movement",
    ],
    "Left Shoulder": [
      "Shoulder pain",
      "Stiffness",
      "Weakness",
      "Swelling",
      "Limited movement",
    ],

    "Right Biceps": ["Pain", "Weakness", "Swelling", "Tightness", "Cramping"],
    "Left Biceps": ["Pain", "Weakness", "Swelling", "Tightness", "Cramping"],
    "Right Elbow": [
      "Elbow pain",
      "Stiffness",
      "Swelling",
      "Weakness",
      "Limited movement",
    ],
    "Left Elbow": [
      "Elbow pain",
      "Stiffness",
      "Swelling",
      "Weakness",
      "Limited movement",
    ],
    "Right Forearm": ["Pain", "Weakness", "Numbness", "Tingling", "Swelling"],
    "Left Forearm": ["Pain", "Weakness", "Numbness", "Tingling", "Swelling"],

    "Right Hand": [
      "Hand pain",
      "Numbness",
      "Tingling",
      "Swelling",
      "Weakness",
      "Stiffness",
    ],
    "Left Hand": [
      "Hand pain",
      "Numbness",
      "Tingling",
      "Swelling",
      "Weakness",
      "Stiffness",
    ],

    Liver: ["Abdominal pain", "Tenderness", "Swelling", "Pressure", "Burning"],
    Stomach: [
      "Stomach pain",
      "Nausea",
      "Bloating",
      "Burning",
      "Cramping",
      "Pressure",
    ],
    "Right Kidney": [
      "Kidney pain",
      "Side pain",
      "Back pain",
      "Pressure",
      "Tenderness",
    ],
    "Left Kidney": [
      "Kidney pain",
      "Side pain",
      "Back pain",
      "Pressure",
      "Tenderness",
    ],
    "Small Intestine": [
      "Abdominal pain",
      "Cramping",
      "Bloating",
      "Diarrhea",
      "Constipation",
    ],
    "Large Intestine": [
      "Abdominal pain",
      "Cramping",
      "Bloating",
      "Constipation",
      "Diarrhea",
    ],
    "Abdominal Muscles": [
      "Muscle pain",
      "Tightness",
      "Weakness",
      "Cramping",
      "Tenderness",
    ],

    "Pelvic Muscles": [
      "Pelvic pain",
      "Muscle pain",
      "Tightness",
      "Weakness",
      "Pressure",
    ],
    Groin: ["Groin pain", "Swelling", "Tenderness", "Pressure", "Numbness"],

    "Right Thigh Muscles": [
      "Thigh pain",
      "Muscle pain",
      "Weakness",
      "Cramping",
      "Swelling",
    ],
    "Left Thigh Muscles": [
      "Thigh pain",
      "Muscle pain",
      "Weakness",
      "Cramping",
      "Swelling",
    ],
    "Right Knee": [
      "Knee pain",
      "Swelling",
      "Stiffness",
      "Weakness",
      "Limited movement",
    ],
    "Left Knee": [
      "Knee pain",
      "Swelling",
      "Stiffness",
      "Weakness",
      "Limited movement",
    ],
    "Right Calf Muscles": [
      "Calf pain",
      "Cramping",
      "Swelling",
      "Tightness",
      "Weakness",
    ],
    "Left Calf Muscles": [
      "Calf pain",
      "Cramping",
      "Swelling",
      "Tightness",
      "Weakness",
    ],
    "Right Foot": [
      "Foot pain",
      "Swelling",
      "Numbness",
      "Tingling",
      "Stiffness",
      "Difficulty walking",
    ],
    "Left Foot": [
      "Foot pain",
      "Swelling",
      "Numbness",
      "Tingling",
      "Stiffness",
      "Difficulty walking",
    ],
    "Right Toes": ["Toe pain", "Numbness", "Tingling", "Swelling", "Stiffness"],
    "Left Toes": ["Toe pain", "Numbness", "Tingling", "Swelling", "Stiffness"],

    "Back of Head": ["Headache", "Pressure", "Pain", "Tenderness", "Numbness"],
    "Upper Neck": ["Neck pain", "Stiffness", "Tenderness", "Numbness"],
    "Lower Neck": ["Neck pain", "Stiffness", "Tightness", "Numbness"],
    "Upper Back Muscles": [
      "Upper back pain",
      "Muscle pain",
      "Stiffness",
      "Tightness",
      "Numbness",
    ],
    "Middle Back Muscles": [
      "Middle back pain",
      "Muscle pain",
      "Stiffness",
      "Tightness",
      "Numbness",
    ],
    "Lower Back Muscles": [
      "Lower back pain",
      "Muscle pain",
      "Stiffness",
      "Tightness",
      "Numbness",
    ],
    "Right Rear Shoulder": [
      "Shoulder pain",
      "Stiffness",
      "Weakness",
      "Swelling",
      "Limited movement",
    ],
    "Left Rear Shoulder": [
      "Shoulder pain",
      "Stiffness",
      "Weakness",
      "Swelling",
      "Limited movement",
    ],
    "Right Gluteal Muscles": [
      "Buttock pain",
      "Muscle pain",
      "Weakness",
      "Tightness",
      "Numbness",
    ],
    "Left Gluteal Muscles": [
      "Buttock pain",
      "Muscle pain",
      "Weakness",
      "Tightness",
      "Numbness",
    ],
  };

  const selectBodyPart = (part: string) => {
    setSelectedPart(part);
  };

  const toggleProblem = (problem: string) => {
    if (!selectedPart) return;
    setSelectedProblems((previous) => {
      const current = previous[selectedPart] || [];
      const alreadySelected = current.includes(problem);
      const updated = alreadySelected
        ? current.filter((item) => item !== problem)
        : [...current, problem];
      return { ...previous, [selectedPart]: updated };
    });
  };

  const updateOtherProblem = (text: string) => {
    if (!selectedPart) return;
    setOtherProblems((previous) => ({ ...previous, [selectedPart]: text }));
  };

  const hasSelection = (part: string) => {
    const symptoms = selectedProblems[part] || [];
    const other = otherProblems[part]?.trim() || "";
    return symptoms.length > 0 || other.length > 0;
  };

  const getRegionStyle = (part: string) => [
    styles.region,
    selectedPart === part && styles.activeRegion,
    hasSelection(part) && styles.savedRegion,
  ];

  const changeView = (newView: ViewMode) => {
    setView(newView);
    setSelectedPart(null);
  };

  const continueToInterview = () => {
    const allParts = new Set([
      ...Object.keys(selectedProblems),
      ...Object.keys(otherProblems),
    ]);

    const selectedParts = Array.from(allParts).filter((part) =>
      hasSelection(part),
    );

    const bodyMapAnswer = selectedParts
      .map((part) => {
        const symptoms = selectedProblems[part] || [];
        const other = otherProblems[part]?.trim() || "";
        const allSymptoms = [
          ...symptoms,
          ...(other ? [`Other: ${other}`] : []),
        ];
        return `${part}: ${allSymptoms.join(", ")}`;
      })
      .join("\n");

    bodyMapStore.set(bodyMapAnswer || "No body area selected.");
    router.back();
  };

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButtonContainer}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={26} color={color.navy} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} accessibilityRole="header">Where does it hurt?</Text>
          <Text style={styles.subtitle}>Tap each area where you have a problem.</Text>
        </View>
      </View>

      <View style={styles.viewButtons} accessibilityRole="tablist">
        {(["front", "back"] as const).map((v) => (
          <Pressable
            key={v}
            style={[styles.viewButton, view === v && styles.activeViewButton]}
            onPress={() => changeView(v)}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === v }}
          >
            <Text style={[styles.viewText, view === v && styles.activeViewText]}>
              {v === "front" ? "Front" : "Back"}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={[styles.bodyContainer, { height: MAP_H * mapScale + 16 }]}>
          <View style={[styles.bodyMapLayer, { transform: [{ scale: mapScale }], marginTop: -(MAP_H * (1 - mapScale)) / 2 }]}>
            <Image
              source={
                view === "front"
                  ? require("../../assets/images/body-front-detailed.png")
                  : require("../../assets/images/body-back-detailed.png")
              }
              style={styles.bodyImage}
              resizeMode="stretch"
            />

            {/* =================================================
                FRONT VIEW — face, torso, arms, hands, legs, feet, toes
            ================================================= */}

            {view === "front" && (
              <>
                {/* ---- FACE (tightened to match small face area) ---- */}
                <Pressable
                  style={[getRegionStyle("Forehead"), styles.foreheadRegion]}
                  onPress={() => selectBodyPart("Forehead")}
                />
                <Pressable
                  style={[getRegionStyle("Right Eye"), styles.rightEyeRegion]}
                  onPress={() => selectBodyPart("Right Eye")}
                />
                <Pressable
                  style={[getRegionStyle("Left Eye"), styles.leftEyeRegion]}
                  onPress={() => selectBodyPart("Left Eye")}
                />
                <Pressable
                  style={[getRegionStyle("Nose"), styles.noseRegion]}
                  onPress={() => selectBodyPart("Nose")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Cheek"),
                    styles.rightCheekRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Cheek")}
                />
                <Pressable
                  style={[getRegionStyle("Left Cheek"), styles.leftCheekRegion]}
                  onPress={() => selectBodyPart("Left Cheek")}
                />
                <Pressable
                  style={[getRegionStyle("Mouth"), styles.mouthRegion]}
                  onPress={() => selectBodyPart("Mouth")}
                />

                {/* ---- NECK ---- */}
                <Pressable
                  style={[getRegionStyle("Neck"), styles.neckRegion]}
                  onPress={() => selectBodyPart("Neck")}
                />

                {/* ---- CHEST / ORGANS ---- */}

                <Pressable
                  style={[getRegionStyle("Right Lung"), styles.rightLungRegion]}
                  onPress={() => selectBodyPart("Right Lung")}
                />
                <Pressable
                  style={[getRegionStyle("Left Lung"), styles.leftLungRegion]}
                  onPress={() => selectBodyPart("Left Lung")}
                />
                <Pressable
                  style={[getRegionStyle("Heart"), styles.heartRegion]}
                  onPress={() => selectBodyPart("Heart")}
                />

                {/* ---- SHOULDERS ---- */}
                <Pressable
                  style={[
                    getRegionStyle("Right Shoulder"),
                    styles.rightShoulderRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Shoulder")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Shoulder"),
                    styles.leftShoulderRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Shoulder")}
                />

                {/* ---- BICEPS / ELBOW / FOREARM ---- */}
                <Pressable
                  style={[
                    getRegionStyle("Right Biceps"),
                    styles.rightBicepsRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Biceps")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Biceps"),
                    styles.leftBicepsRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Biceps")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Elbow"),
                    styles.rightElbowRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Elbow")}
                />
                <Pressable
                  style={[getRegionStyle("Left Elbow"), styles.leftElbowRegion]}
                  onPress={() => selectBodyPart("Left Elbow")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Forearm"),
                    styles.rightForearmRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Forearm")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Forearm"),
                    styles.leftForearmRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Forearm")}
                />

                {/* ---- HANDS (repositioned lower, next to thighs where hands actually hang) ---- */}
                <Pressable
                  style={[getRegionStyle("Right Hand"), styles.rightHandRegion]}
                  onPress={() => selectBodyPart("Right Hand")}
                />
                <Pressable
                  style={[getRegionStyle("Left Hand"), styles.leftHandRegion]}
                  onPress={() => selectBodyPart("Left Hand")}
                />

                {/* ---- ABDOMEN / ORGANS ---- */}
                <Pressable
                  style={[getRegionStyle("Liver"), styles.liverRegion]}
                  onPress={() => selectBodyPart("Liver")}
                />
                <Pressable
                  style={[getRegionStyle("Stomach"), styles.stomachRegion]}
                  onPress={() => selectBodyPart("Stomach")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Kidney"),
                    styles.rightKidneyRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Kidney")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Kidney"),
                    styles.leftKidneyRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Kidney")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Large Intestine"),
                    styles.largeIntestineRegion,
                  ]}
                  onPress={() => selectBodyPart("Large Intestine")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Small Intestine"),
                    styles.smallIntestineRegion,
                  ]}
                  onPress={() => selectBodyPart("Small Intestine")}
                />

                {/* ---- PELVIS ---- */}
                <Pressable
                  style={[
                    getRegionStyle("Pelvic Muscles"),
                    styles.pelvicMusclesRegion,
                  ]}
                  onPress={() => selectBodyPart("Pelvic Muscles")}
                />

                {/* ---- THIGHS / KNEES / CALVES ---- */}
                <Pressable
                  style={[
                    getRegionStyle("Right Thigh Muscles"),
                    styles.rightThighRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Thigh Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Thigh Muscles"),
                    styles.leftThighRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Thigh Muscles")}
                />
                <Pressable
                  style={[getRegionStyle("Right Knee"), styles.rightKneeRegion]}
                  onPress={() => selectBodyPart("Right Knee")}
                />
                <Pressable
                  style={[getRegionStyle("Left Knee"), styles.leftKneeRegion]}
                  onPress={() => selectBodyPart("Left Knee")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Calf Muscles"),
                    styles.rightCalfRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Calf Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Calf Muscles"),
                    styles.leftCalfRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Calf Muscles")}
                />

                {/* ---- FEET + TOES (toes as separate small region at tip of foot) ---- */}
                <Pressable
                  style={[getRegionStyle("Right Foot"), styles.rightFootRegion]}
                  onPress={() => selectBodyPart("Right Foot")}
                />
                <Pressable
                  style={[getRegionStyle("Left Foot"), styles.leftFootRegion]}
                  onPress={() => selectBodyPart("Left Foot")}
                />
                <Pressable
                  style={[getRegionStyle("Right Toes"), styles.rightToesRegion]}
                  onPress={() => selectBodyPart("Right Toes")}
                />
                <Pressable
                  style={[getRegionStyle("Left Toes"), styles.leftToesRegion]}
                  onPress={() => selectBodyPart("Left Toes")}
                />
              </>
            )}

            {/* =================================================
                BACK VIEW — ONLY head, neck, shoulders, back muscles, glutes.
                Arms, forearms, hands, legs, calves, feet are
                intentionally NOT clickable here (only on Front).
            ================================================= */}

            {view === "back" && (
              <>
                <Pressable
                  style={[
                    getRegionStyle("Back of Head"),
                    styles.backHeadRegion,
                  ]}
                  onPress={() => selectBodyPart("Back of Head")}
                />

                <Pressable
                  style={[
                    getRegionStyle("Upper Back Muscles"),
                    styles.upperBackRegion,
                  ]}
                  onPress={() => selectBodyPart("Upper Back Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Middle Back Muscles"),
                    styles.middleBackRegion,
                  ]}
                  onPress={() => selectBodyPart("Middle Back Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Lower Back Muscles"),
                    styles.lowerBackRegion,
                  ]}
                  onPress={() => selectBodyPart("Lower Back Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Right Gluteal Muscles"),
                    styles.rightGluteRegion,
                  ]}
                  onPress={() => selectBodyPart("Right Gluteal Muscles")}
                />
                <Pressable
                  style={[
                    getRegionStyle("Left Gluteal Muscles"),
                    styles.leftGluteRegion,
                  ]}
                  onPress={() => selectBodyPart("Left Gluteal Muscles")}
                />
              </>
            )}
          </View>
        </View>

        {selectedPart && (
          <View style={styles.problemContainer}>
            <Text style={styles.selectedLabel}>Selected area</Text>
            <Text style={styles.selectedPart}>{selectedPart}</Text>
            <Text style={styles.sectionTitle}>What do you feel there?</Text>
            <Text style={styles.sectionSubtitle}>Choose all that apply.</Text>

            <View style={styles.problemList}>
              {(problems[selectedPart] || []).map((problem) => {
                const isSelected = (
                  selectedProblems[selectedPart] || []
                ).includes(problem);
                return (
                  <Pressable
                    key={problem}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    style={[
                      styles.problemButton,
                      isSelected && styles.selectedProblemButton,
                    ]}
                    onPress={() => toggleProblem(problem)}
                  >
                    <Text
                      style={[
                        styles.problemText,
                        isSelected && styles.selectedProblemText,
                      ]}
                    >
                      {isSelected ? "✓ " : ""}
                      {problem}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionTitle}>Anything else</Text>
            <Text style={styles.sectionSubtitle}>
              Describe anything else you are experiencing.
            </Text>

            <TextInput
              style={styles.otherInput}
              value={otherProblems[selectedPart] || ""}
              onChangeText={updateOtherProblem}
              placeholder="For example: a burning feeling when I swallow"
              placeholderTextColor={color.faint}
              accessibilityLabel={`Describe anything else about your ${selectedPart}`}
              multiline
              textAlignVertical="top"
            />

            <Button label="Continue to consultation" onPress={continueToInterview} style={{ minHeight: 52 }} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
