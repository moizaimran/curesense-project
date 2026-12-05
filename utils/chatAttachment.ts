// Picking a file to send in the consultation chat: a new photo, a photo from
// the library, or a PDF / image document. The backend accepts JPEG, PNG and PDF.
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import type * as ImagePickerModule from "expo-image-picker";

export const CHAT_FILE_MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "application/pdf"];

export type ChatFile = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  isImage: boolean;
  base64?: string; // already read (photos); documents are read when sending
};

// expo-image-picker is a native module: an app build made before it was added
// doesn't have it, so load it lazily and fall back to the document picker.
function imagePicker(): typeof ImagePickerModule | null {
  try {
    return require("expo-image-picker");
  } catch {
    return null;
  }
}

export const canUsePhotoPicker = () => Platform.OS !== "web" && !!imagePicker();

function check(file: ChatFile): ChatFile {
  if (!ALLOWED_TYPES.includes(file.mimeType)) throw new Error("You can send JPG or PNG photos and PDF documents.");
  if (file.size && file.size > CHAT_FILE_MAX_BYTES) throw new Error("File must be under 15 MB.");
  return file;
}

async function fromPicker(source: "camera" | "library"): Promise<ChatFile | null> {
  const IP = imagePicker();
  if (!IP) return pickDocument();

  if (source === "camera") {
    const perm = await IP.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Camera access is off. Turn it on in Settings to take a photo.");
  }
  const options: ImagePickerModule.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.7, // smaller upload, still clear for a doctor
    base64: true,
    // iPhone photos are HEIC by default; ask for a JPEG the server understands
    preferredAssetRepresentationMode: IP.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  const result = source === "camera" ? await IP.launchCameraAsync(options) : await IP.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return null;

  const a = result.assets[0];
  const mimeType = a.mimeType === "image/png" ? "image/png" : "image/jpeg";
  return check({
    uri: a.uri,
    name: a.fileName || `photo-${Date.now()}.${mimeType === "image/png" ? "png" : "jpg"}`,
    mimeType,
    size: a.fileSize ?? (a.base64 ? Math.round((a.base64.length * 3) / 4) : undefined),
    isImage: true,
    base64: a.base64 ?? undefined,
  });
}

export const takePhoto = () => fromPicker("camera");
export const choosePhoto = () => fromPicker("library");

export async function pickDocument(): Promise<ChatFile | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ALLOWED_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const f = picked.assets[0];
  const mimeType = f.mimeType || (/\.pdf$/i.test(f.name) ? "application/pdf" : "image/jpeg");
  return check({ uri: f.uri, name: f.name || "document", mimeType, size: f.size, isImage: mimeType.startsWith("image/") });
}

export async function readBase64(file: ChatFile): Promise<string> {
  if (file.base64) return file.base64;
  if (Platform.OS === "web") {
    const blob = await (await fetch(file.uri)).blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const r = String(reader.result || "");
        const comma = r.indexOf(",");
        if (comma === -1) reject(new Error("Could not read the file"));
        else resolve(r.slice(comma + 1));
      };
      reader.onerror = () => reject(new Error("Could not read the file"));
      reader.readAsDataURL(blob);
    });
  }
  return FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
}

export function formatSize(bytes?: number) {
  if (!bytes) return "";
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
