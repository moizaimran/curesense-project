import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, TouchableOpacity } from "react-native";

// Opens the "share with a doctor" screen for one scan.
export default function ShareScanButton({ imageId, label }: { imageId: string; label?: string }) {
  const router = useRouter();
  return (
    <TouchableOpacity
      style={s.btn}
      activeOpacity={0.8}
      onPress={() => router.push({ pathname: "/(patient)/share-scan", params: { image_id: imageId, label: label ?? "" } } as any)}
    >
      <Ionicons name="share-social-outline" size={17} color="#C4B5FD" />
      <Text style={s.text}>Share with a doctor</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(167,139,250,0.35)",
    backgroundColor: "rgba(139,92,246,0.12)",
    paddingHorizontal: 14,
    marginTop: 10,
  },
  text: { color: "#DDD6FE", fontSize: 13.5, fontWeight: "700" },
});
