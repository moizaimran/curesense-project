import { useRouter } from "expo-router";
import { View } from "react-native";

import { Button } from "@/components/ui";
import { space } from "@/constants/theme";

// Opens the "share with a doctor" screen for one scan.
export default function ShareScanButton({ imageId, label }: { imageId: string; label?: string }) {
  const router = useRouter();
  return (
    <View style={{ marginTop: space.sm }}>
      <Button
        label="Share with a doctor"
        icon="share-social-outline"
        onPress={() => router.push({ pathname: "/(patient)/share-scan", params: { image_id: imageId, label: label ?? "" } } as any)}
      />
    </View>
  );
}
