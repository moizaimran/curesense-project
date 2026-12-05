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
  return /timed? ?out|timeout/i.test(msg) ? SCAN_TIMEOUT_MESSAGE : SCAN_FAILED_MESSAGE;
}
