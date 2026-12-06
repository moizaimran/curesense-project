import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";

export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type PickedImage = { base64: string; mimeType: string; uri: string };

// Problem with a picked file, or "" if it's fine.
export function photoProblem(mimeType: string | undefined, size: number | undefined): string {
  if (mimeType && !PHOTO_TYPES.includes(mimeType)) return "Please choose a JPG, PNG or WebP image.";
  if (size && size > PHOTO_MAX_BYTES) return "Photo must be under 3 MB.";
  return "";
}

async function webBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const r = String(reader.result || "");
      const comma = r.indexOf(",");
      comma === -1 ? reject(new Error("Could not read the image")) : resolve(r.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("Could not read the image"));
    reader.readAsDataURL(blob);
  });
}

// Opens the picker for one photo. Returns null if the user cancels;
// throws an Error with a friendly message if the file isn't usable.
export async function pickPhoto(): Promise<PickedImage | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: PHOTO_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const file = picked.assets[0];
  const problem = photoProblem(file.mimeType, file.size);
  if (problem) throw new Error(problem);

  const base64 = Platform.OS === "web"
    ? await webBase64(file.uri)
    : await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
  return { base64, mimeType: file.mimeType || "image/jpeg", uri: file.uri };
}
