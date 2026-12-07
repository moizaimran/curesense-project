// Tests for utils/feeFilter.ts
import { cleanFee, customFeeProblem, feeParams, feeIsActive } from "@/utils/feeFilter";

describe("cleanFee", () => {
  test("strips non-digit characters", () => {
    expect(cleanFee("Rs 1,500")).toBe("1500");
  });
  test("caps at 6 digits", () => {
    expect(cleanFee("12345678")).toBe("123456");
  });
  test("empty string", () => {
    expect(cleanFee("")).toBe("");
  });
  test("undefined/null safety", () => {
    expect(cleanFee(null as any)).toBe("");
  });
});

describe("customFeeProblem", () => {
  test("returns message when min > max", () => {
    expect(customFeeProblem("2000", "1000")).toBeTruthy();
  });
  test("no problem when min <= max", () => {
    expect(customFeeProblem("1000", "2000")).toBe("");
  });
  test("no problem when either is empty", () => {
    expect(customFeeProblem("", "2000")).toBe("");
    expect(customFeeProblem("1000", "")).toBe("");
  });
});

describe("feeParams", () => {
  test("returns empty for no preset", () => {
    expect(feeParams("", "", "")).toEqual({});
  });
  test("preset '1000' returns max_fee", () => {
    expect(feeParams("1000", "", "")).toEqual({ max_fee: "1000" });
  });
  test("custom with valid min/max", () => {
    expect(feeParams("custom", "500", "1500")).toEqual({ min_fee: "500", max_fee: "1500" });
  });
  test("custom with only max", () => {
    expect(feeParams("custom", "", "1500")).toEqual({ max_fee: "1500" });
  });
  test("custom with invalid range returns empty", () => {
    expect(feeParams("custom", "2000", "1000")).toEqual({});
  });
});

describe("feeIsActive", () => {
  test("true when preset is set", () => {
    expect(feeIsActive("2000", "", "")).toBe(true);
  });
  test("false when no preset", () => {
    expect(feeIsActive("", "", "")).toBe(false);
  });
  test("true when custom range is valid", () => {
    expect(feeIsActive("custom", "100", "2000")).toBe(true);
  });
});
