// Find Doctor fee filter: presets ("up to Rs X") or a custom min/max typed by the patient.

export type FeePreset = "" | "1000" | "2000" | "3000" | "custom";

// Keep digits only (patients may type "1,500" or "Rs 1500")
export function cleanFee(input: string): string {
  return (input || "").replace(/\D/g, "").slice(0, 6);
}

export function customFeeProblem(min: string, max: string): string {
  if (min && max && Number(min) > Number(max)) return "Minimum fee can't be more than the maximum.";
  return "";
}

// Query params for the doctors search
export function feeParams(preset: FeePreset, min: string, max: string): Record<string, string> {
  if (!preset) return {};
  if (preset !== "custom") return { max_fee: preset };
  if (customFeeProblem(min, max)) return {};
  const out: Record<string, string> = {};
  if (min) out.min_fee = String(Number(min));
  if (max) out.max_fee = String(Number(max));
  return out;
}

export function feeIsActive(preset: FeePreset, min: string, max: string): boolean {
  return Object.keys(feeParams(preset, min, max)).length > 0;
}
