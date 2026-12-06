import { friendlyScanError, SCAN_FAILED_MESSAGE, SCAN_TIMEOUT_MESSAGE } from "@/utils/scanError";

describe("friendlyScanError", () => {
  it("hides raw SageMaker errors and the AWS account number", () => {
    const raw =
      'Analysis failed: An error occurred (ModelError) when calling the InvokeEndpoint operation (reached max retries: 0): Received server error (0) from primary with message "Your invocation timed out while waiting for a response from container primary." See https://ap-southeast-2.console.aws.amazon.com/cloudwatch/home in account 593964940466 for more information.';
    const out = friendlyScanError(raw);
    expect(out).toBe(SCAN_TIMEOUT_MESSAGE);
    expect(out).not.toMatch(/593964940466|aws|InvokeEndpoint/i);
  });

  it("uses the general message for other technical errors", () => {
    expect(friendlyScanError("ClientError: Throttling")).toBe(SCAN_FAILED_MESSAGE);
  });

  it("keeps short plain messages written for people", () => {
    expect(friendlyScanError("This file type isn't supported.")).toBe("This file type isn't supported.");
  });

  it("falls back when there is no message", () => {
    expect(friendlyScanError("")).toBe(SCAN_FAILED_MESSAGE);
    expect(friendlyScanError(undefined)).toBe(SCAN_FAILED_MESSAGE);
  });
});
