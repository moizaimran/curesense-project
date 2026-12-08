import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { Platform, Text, View, type ColorValue } from "react-native";

import { color, font } from "@/constants/theme";
import { useUnreadReplies } from "@/utils/unreadReplies";
import { useUnseenCompleted } from "@/utils/unseenCompleted";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

// Clinic daylight tab bar: white surface, one hairline. The active tab gets a
// filled icon and a short navy bar along the top edge; no gradients or glow.
function TabIcon({ name, focused, tint }: { name: string; focused: boolean; tint: string }) {
  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          position: "absolute",
          top: -11,
          width: 24,
          height: 3,
          borderRadius: 2,
          backgroundColor: focused ? color.navy : "transparent",
        }}
      />
      <Ionicons name={(focused ? name : `${name}-outline`) as IconName} size={24} color={tint} />
    </View>
  );
}

const icon =
  (name: string) =>
  ({ color: tint, focused }: { color: ColorValue; focused: boolean }) => (
    <TabIcon name={name} focused={focused} tint={tint as string} />
  );

export default function PatientTabsLayout() {
  const unreadReplies = useUnreadReplies();
  const unseenCompleted = useUnseenCompleted();
  const appointmentsBadge = unreadReplies + unseenCompleted;
  return (
    <Tabs
      initialRouteName="chat"
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        tabBarStyle: {
          backgroundColor: color.surface,
          borderTopColor: color.line,
          borderTopWidth: 1,
          height: Platform.OS === "ios" ? 86 : 68,
          paddingBottom: Platform.OS === "ios" ? 28 : 10,
          paddingTop: 10,
        },
        tabBarActiveTintColor: color.navy,
        tabBarInactiveTintColor: color.faint,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12, marginTop: 2 },
      }}
    >
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: icon("person-circle") }} />
      <Tabs.Screen name="interview" options={{ title: "Consult", tabBarIcon: icon("mic") }} />
      <Tabs.Screen name="reports" options={{ title: "Reports", tabBarIcon: icon("document-text") }} />
      <Tabs.Screen
        name="chat"
        options={{
          // Same name as the screen title. The label shrinks slightly only on
          // the narrowest phones so the whole word fits under the icon.
          title: "Appointments",
          tabBarLabel: ({ color: tint }) => (
            <Text
              style={{ fontFamily: font.semibold, fontSize: 12, marginTop: 2, color: tint }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              Appointments
            </Text>
          ),
          // Unread doctor replies + unseen completed appointments
          tabBarBadge: appointmentsBadge > 0 ? appointmentsBadge : undefined,
          tabBarBadgeStyle: { backgroundColor: color.danger, color: color.onPrimary, fontFamily: font.bold, fontSize: 12 },
          tabBarIcon: icon("calendar"),
        }}
      />
      <Tabs.Screen name="scan" options={{ title: "Scan", tabBarIcon: icon("scan") }} />
    </Tabs>
  );
}
