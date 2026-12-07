// The fake API data used by the browser tests must match the real API's
// contracts (../../../contracts). The backend checks its real responses against
// the same schemas (backend/tests/contracts.test.js), so if either side changes
// a response shape, one of the two test suites fails.
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { DOCTOR, ADMIN, PENDING_DOCTOR } from "../../e2e/helpers/backend";
import { CONFIRMED_APPOINTMENT, REPORT, PENDING_APPOINTMENT } from "../../e2e/helpers/fixtures";

// Tests run from web/ (jsdom has no file URL for this module), so resolve from there
const CONTRACTS = path.resolve(globalThis.process.cwd(), "..", "contracts");
const ajv = new Ajv({ allErrors: true, strict: false });
const validator = (name) =>
  ajv.getSchema(name) || ajv.compile(JSON.parse(fs.readFileSync(path.join(CONTRACTS, `${name}.schema.json`), "utf8")));

function check(name, data) {
  const validate = validator(name);
  const ok = validate(data);
  return ok ? [] : validate.errors.map((e) => `${e.instancePath || "(root)"} ${e.message}`);
}

describe("browser-test fakes match the API contracts", () => {
  test.each([["doctor", DOCTOR], ["admin", ADMIN], ["pending doctor", PENDING_DOCTOR]])("sign-in session for a %s", (_, user) => {
    expect(check("session", { access_token: `token-${user.id}`, expires_in: 900, user })).toEqual([]);
  });

  test("appointment as the doctor's case page reads it", () => {
    expect(check("appointment.doctor", CONFIRMED_APPOINTMENT)).toEqual([]);
  });

  test("AI report as the doctor's case page reads it", () => {
    expect(check("report.doctor", REPORT)).toEqual([]);
  });

  test("admin appointment review queue", () => {
    expect(check("admin-appointments", { total: 1, results: [PENDING_APPOINTMENT] })).toEqual([]);
  });

  test("the contracts catch a drifted shape", () => {
    const drifted = { ...REPORT, interpreted_diagnoses: [{ name: "MI", code: "I21.9", plausibility: "very likely" }] };
    expect(check("report.doctor", drifted).length).toBeGreaterThan(0);
  });
});
