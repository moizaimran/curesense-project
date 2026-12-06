// Shown for a link to a screen that doesn't exist (an old or mistyped deep link).
import { Stack, useRouter } from "expo-router";
import { View } from "react-native";

import { Button, EmptyState, Screen } from "@/components/ui";

export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ flex: 1, justifyContent: "center" }}>
        <EmptyState
          icon="compass-outline"
          title="This page isn't available"
          message="The link may be old or mistyped. Go back to the start to carry on."
          action={<Button label="Go to the start" onPress={() => router.replace("/")} />}
        />
      </View>
    </Screen>
  );
}
