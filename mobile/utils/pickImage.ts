import * as ImagePicker from "expo-image-picker";

export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type PickedImage = { base64: string; mimeType: string; uri: string };

// Problem with a picked file, or "" if it's fine.
export function photoProblem(mimeType: string | undefined, size: number | undefined): string {
  if (mimeType && !PHOTO_TYPES.includes(mimeType)) return "Please choose a JPG, PNG or WebP image.";
  if (size && size > PHOTO_MAX_BYTES) return "Photo must be under 3 MB.";
  return "";
}

// Opens the Photos picker for one image. Returns null if the user cancels;
// throws an Error with a friendly message if the file isn't usable.
export async function pickPhoto(): Promise<PickedImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 1,
    base64: true,
  });

  if (result.canceled || !result.assets?.[0]) return null;

  const asset = result.assets[0];
  const problem = photoProblem(asset.mimeType, asset.fileSize);
  if (problem) throw new Error(problem);

  if (!asset.base64) throw new Error("Could not read the image");

  return { base64: asset.base64, mimeType: asset.mimeType || "image/jpeg", uri: asset.uri };
}
