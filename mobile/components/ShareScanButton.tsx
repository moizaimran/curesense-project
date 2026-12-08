import { useRouter } from "expo-router";
import { View } from "react-native";

import { Button } from "@/components/ui";
import { space } from "@/constants/theme";

// Opens the "share with a doctor" screen for one scan.
// If `onBeforeNavigate` is provided (e.g. to close a modal), it is called first
// and navigation is deferred until after the modal's slide animation completes.
export default function ShareScanButton({
  imageId,
  label,
  onBeforeNavigate,
}: {
  imageId: string;
  label?: string;
  onBeforeNavigate?: () => void;
}) {
  const router = useRouter();

  function handlePress() {
    const navigate = () =>
      router.push({ pathname: "/(patient)/share-scan", params: { image_id: imageId, label: label ?? "" } } as any);

    if (onBeforeNavigate) {
      onBeforeNavigate();
      // Wait for the modal slide-out animation (~300 ms) before pushing the route
      setTimeout(navigate, 350);
    } else {
      navigate();
    }
  }

  return (
    <View style={{ marginTop: space.sm }}>
      <Button label="Share with a doctor" icon="share-social-outline" onPress={handlePress} />
    </View>
  );
}
