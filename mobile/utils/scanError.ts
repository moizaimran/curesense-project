// Turns a scan's stored error_message into something a patient can act on.
//
// The backend sometimes stores raw infrastructure errors (SageMaker timeouts,
// CloudWatch links, AWS account numbers). Those must never reach the patient:
// they leak internals and tell the reader nothing they can do. Short, plain
// messages written for people (e.g. "This file type isn't supported") pass
// through unchanged.

export const SCAN_FAILED_MESSAGE =
  "We couldn't analyse this scan. Try uploading it again in a few minutes. If it keeps failing, share it with your doctor instead.";

export const SCAN_TIMEOUT_MESSAGE =
  "The analysis took too long and stopped. Try uploading the scan again in a few minutes.";

// #19 — shown when the upload itself fails (network drop, request never reached backend)
export const SCAN_UPLOAD_FAILED_MESSAGE =
  "Upload failed. Check your internet connection and try again. Your scan was not saved.";

// #7 / #8 — shown as a tip in the upload UI before sending
export const SCAN_UPLOAD_QUALITY_TIP =
  "For best results, upload the original digital file from your hospital or radiology centre — not a photo or screenshot of the scan.";

// #1 — AI analysis disclaimer (also returned by backend as ai_disclaimer field)
export const AI_DISCLAIMER =
  "AI analysis is for informational purposes only. It does not replace professional medical diagnosis. Always consult a qualified doctor to interpret these findings.";

const TECHNICAL = [
  /https?:\/\//i,
  /\b(aws|sagemaker|cloudwatch|endpoint|invoke\w*|boto|botocore|lambda)\b/i,
  /\b(exception|traceback|stack|errno|ModelError|ClientError)\b/i,
  /\boperation\b/i,
  /\baccount \d{6,}/i,
  /\b\d{12}\b/, // AWS account ids
  /[{}[\]<>]/,
];

export function friendlyScanError(raw?: string | null): string {
  const msg = (raw ?? "").trim();
  if (!msg) return SCAN_FAILED_MESSAGE;
  const technical = msg.length > 160 || TECHNICAL.some((re) => re.test(msg));
  if (!technical) return msg;
  if (/timed? ?out|timeout/i.test(msg)) return SCAN_TIMEOUT_MESSAGE;
  if (/network|ECONNREFUSED|ENOTFOUND|fetch/i.test(msg)) return SCAN_UPLOAD_FAILED_MESSAGE;
  return SCAN_FAILED_MESSAGE;
}
