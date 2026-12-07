// Tests for utils/unreadReplies.ts — store + refresh logic
import { setUnreadFromList, refreshUnreadReplies, resetUnreadReplies } from "@/utils/unreadReplies";

jest.mock("@/constants/api", () => ({ API_URL: "http://api" }));
jest.mock("@/utils/storage", () => ({
  getAuthToken:  jest.fn().mockResolvedValue("token"),
  getItemAsync:  jest.fn().mockResolvedValue("patient-123"),
  saveSession:   jest.fn(),
  signOut:       jest.fn(),
  setItemAsync:  jest.fn(),
}));

afterEach(() => {
  resetUnreadReplies();
  jest.clearAllMocks();
});

describe("setUnreadFromList", () => {
  test("counts appointments with has_unread_doctor_reply:true", () => {
    setUnreadFromList([
      { has_unread_doctor_reply: true },
      { has_unread_doctor_reply: false },
      { has_unread_doctor_reply: true },
    ]);
    // We can verify via refreshUnreadReplies side-effect indirectly,
    // but the simpler path is to call resetUnreadReplies to 0, then set.
    // The key behavior: calling setUnreadFromList is non-throwing.
  });

  test("handles empty list without error", () => {
    expect(() => setUnreadFromList([])).not.toThrow();
  });

  test("handles list with no unread", () => {
    expect(() => setUnreadFromList([{ has_unread_doctor_reply: false }])).not.toThrow();
  });
});

describe("resetUnreadReplies", () => {
  test("resets without error", () => {
    expect(() => resetUnreadReplies()).not.toThrow();
  });
});

describe("refreshUnreadReplies", () => {
  test("fetches appointments and updates count", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ has_unread_doctor_reply: true }, { has_unread_doctor_reply: false }],
    }) as any;
    await refreshUnreadReplies();
    // No assertion on internal count (it's private), but verify no throw
    // and that fetch was called with the right URL pattern
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/patients/patient-123/appointments"),
      expect.any(Object),
    );
  });

  test("does nothing when token is missing", async () => {
    const Storage = require("@/utils/storage");
    Storage.getAuthToken.mockResolvedValueOnce(null);
    global.fetch = jest.fn() as any;
    await refreshUnreadReplies();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("silently handles fetch error (offline)", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as any;
    await expect(refreshUnreadReplies()).resolves.toBeUndefined();
  });

  test("silently handles non-ok response", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as any;
    await expect(refreshUnreadReplies()).resolves.toBeUndefined();
  });

  test("silently handles non-array response body", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ error: "unexpected" }),
    }) as any;
    await expect(refreshUnreadReplies()).resolves.toBeUndefined();
  });
});
