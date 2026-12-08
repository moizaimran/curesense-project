// Tests for utils/auth.ts — sign-in logic and role guard.
// Fetch and storage are mocked.
import { signInWithPassword, signInWithGoogleToken } from "@/utils/auth";

jest.mock("@/constants/api", () => ({ API_URL: "http://api" }));

const mockSaveSession  = jest.fn().mockResolvedValue(undefined);
const mockSignOut      = jest.fn().mockResolvedValue(undefined);
const mockSetItemAsync = jest.fn().mockResolvedValue(undefined);

jest.mock("@/utils/storage", () => ({
  saveSession:    (...a: any[]) => mockSaveSession(...a),
  signOut:        ()            => mockSignOut(),
  setItemAsync:   (...a: any[]) => mockSetItemAsync(...a),
  getItemAsync:   jest.fn().mockResolvedValue(null),
  getAuthToken:   jest.fn().mockResolvedValue("tok"),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

function mockFetch(status: number, body: object) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as any;
}

afterEach(() => { jest.clearAllMocks(); });

// ── signInWithPassword ────────────────────────────────────────────────────────

describe("signInWithPassword", () => {
  test("returns ok:true and saves session for a patient account", async () => {
    mockFetch(200, { user: { role: "patient", patient_id: "pid1", profile_complete: true }, token: "t" });
    const result = await signInWithPassword("p@t.com", "pass123");
    expect(result).toMatchObject({ ok: true, profileComplete: true });
    expect(mockSaveSession).toHaveBeenCalledTimes(1);
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  test("profile_complete:false → profileComplete:false", async () => {
    mockFetch(200, { user: { role: "patient", patient_id: "pid2", profile_complete: false }, token: "t" });
    const result = await signInWithPassword("p2@t.com", "pass");
    expect(result).toMatchObject({ ok: true, profileComplete: false });
  });

  test("rejects non-patient role and signs out", async () => {
    mockFetch(200, { user: { role: "doctor", patient_id: null }, token: "t" });
    const result = await signInWithPassword("dr@t.com", "pass");
    expect(result.ok).toBe(false);
    if (!result.ok && !result.unverified) {
      expect(result.error).toMatch(/patients/i);
    }
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  test("returns unverified:true when backend sends EMAIL_NOT_VERIFIED", async () => {
    mockFetch(401, { code: "EMAIL_NOT_VERIFIED" });
    const result = await signInWithPassword("u@t.com", "pass");
    expect(result).toMatchObject({ ok: false, unverified: true });
  });

  test("returns error on HTTP error response", async () => {
    mockFetch(400, { error: "Invalid credentials" });
    const result = await signInWithPassword("bad@t.com", "wrong");
    expect(result).toMatchObject({ ok: false, error: "Invalid credentials" });
  });

  test("returns error when fetch throws (network down)", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("Network error")) as any;
    const result = await signInWithPassword("p@t.com", "pass");
    expect(result).toMatchObject({ ok: false });
    if (!result.ok && !result.unverified) {
      expect(result.error).toMatch(/connect/i);
    }
  });
});

// ── signInWithGoogleToken ─────────────────────────────────────────────────────

describe("signInWithGoogleToken", () => {
  test("returns ok:true for a valid patient Google sign-in", async () => {
    mockFetch(200, { user: { role: "patient", patient_id: "pid3", profile_complete: true }, token: "gt" });
    const result = await signInWithGoogleToken("google-id-token");
    expect(result).toMatchObject({ ok: true });
  });

  test("returns error on failure response", async () => {
    mockFetch(401, { error: "Google token invalid" });
    const result = await signInWithGoogleToken("bad-token");
    expect(result).toMatchObject({ ok: false, error: "Google token invalid" });
  });

  test("returns error when fetch throws", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as any;
    const result = await signInWithGoogleToken("tok");
    expect(result.ok).toBe(false);
  });
});
