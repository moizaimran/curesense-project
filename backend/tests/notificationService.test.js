// =============================================================================
// Backend/tests/notificationService.test.js
//
// Unit tests for services/notificationService.js.
// All external I/O is mocked: axios (Expo push endpoint) and mongoose User model.
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

jest.mock("axios");
jest.mock("../services/inAppNotificationService", () => ({
  create: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../utils/logger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
}));

const axios  = require("axios");
const inApp  = require("../services/inAppNotificationService");
const logger = require("../utils/logger");
const mongoose = require("mongoose");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User = require("../models/User");

const { sendPushNotification, notifyUser } = require("../services/notificationService");

beforeAll(() => connect());
afterAll(() => closeDatabase());
afterEach(async () => {
  await clearDatabase();
  jest.clearAllMocks();
});

// ── sendPushNotification ──────────────────────────────────────────────────────

describe("sendPushNotification", () => {
  test("sends POST to Expo when token is a valid ExponentPushToken", async () => {
    axios.post.mockResolvedValueOnce({ status: 200 });
    await sendPushNotification("ExponentPushToken[xxxyyy]", { title: "Hello", body: "World" });
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [url, payload] = axios.post.mock.calls[0];
    expect(url).toContain("exp.host");
    expect(payload.to).toBe("ExponentPushToken[xxxyyy]");
    expect(payload.title).toBe("Hello");
    expect(payload.body).toBe("World");
    expect(payload.sound).toBe("default");
  });

  test("sends POST when token starts with ExpoExpoPushToken", async () => {
    axios.post.mockResolvedValueOnce({ status: 200 });
    await sendPushNotification("ExpoExpoPushToken[abc]", { title: "T", body: "B" });
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  test("does nothing when token is null", async () => {
    await sendPushNotification(null, { title: "T", body: "B" });
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does nothing when token is empty string", async () => {
    await sendPushNotification("", { title: "T", body: "B" });
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does nothing when token is an unrecognised format (non-Expo)", async () => {
    await sendPushNotification("some-other-token", { title: "T", body: "B" });
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does not throw when axios fails — logs warning instead", async () => {
    axios.post.mockRejectedValueOnce(new Error("Network error"));
    await expect(
      sendPushNotification("ExponentPushToken[x]", { title: "T", body: "B" })
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  test("passes optional data payload through to Expo", async () => {
    axios.post.mockResolvedValueOnce({ status: 200 });
    await sendPushNotification("ExponentPushToken[x]", {
      title: "T", body: "B", data: { appointment_id: "abc123" },
    });
    const [, payload] = axios.post.mock.calls[0];
    expect(payload.data).toEqual({ appointment_id: "abc123" });
  });
});

// ── notifyUser ────────────────────────────────────────────────────────────────

describe("notifyUser", () => {
  test("creates an in-app notification and sends push when user has a token", async () => {
    const uid = new mongoose.Types.ObjectId();
    await User.create({
      _id: uid, name: "Patient A", email: "pa@test.com",
      role: "patient", provider_uid: uid.toString(),
      expo_push_token: "ExponentPushToken[test]",
    });
    axios.post.mockResolvedValueOnce({ status: 200 });

    const payload = { title: "New scan uploaded", body: "Your scan is ready.", data: { appointment_id: "appt1" } };
    await notifyUser(uid, payload);

    expect(inApp.create).toHaveBeenCalledTimes(1);
    expect(inApp.create.mock.calls[0][0].toString()).toBe(uid.toString());
    expect(inApp.create.mock.calls[0][1]).toMatchObject({ title: "New scan uploaded" });

    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  test("creates in-app notification even when user has no push token", async () => {
    const uid = new mongoose.Types.ObjectId();
    await User.create({
      _id: uid, name: "Patient B", email: "pb@test.com",
      role: "patient", provider_uid: uid.toString(),
      // no expo_push_token
    });

    await notifyUser(uid, { title: "T", body: "B" });

    expect(inApp.create).toHaveBeenCalledTimes(1);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does not throw when User lookup fails — logs warning", async () => {
    const badId = new mongoose.Types.ObjectId(); // doesn't exist in DB
    await expect(
      notifyUser(badId, { title: "T", body: "B" })
    ).resolves.toBeUndefined();
    // inApp.create should still have been called
    expect(inApp.create).toHaveBeenCalledTimes(1);
  });

  test("in-app notification link is /patients when no appointment_id in data", async () => {
    const uid = new mongoose.Types.ObjectId();
    await User.create({
      _id: uid, name: "PC", email: "pc@test.com",
      role: "patient", provider_uid: uid.toString(),
    });
    await notifyUser(uid, { title: "T", body: "B", data: {} });
    const opts = inApp.create.mock.calls[0][1];
    expect(opts.link).toBe("/patients");
    expect(opts.appointmentId).toBeNull();
  });

  test("in-app notification link is /cases/:id when appointment_id present", async () => {
    const uid = new mongoose.Types.ObjectId();
    await User.create({
      _id: uid, name: "PD", email: "pd@test.com",
      role: "patient", provider_uid: uid.toString(),
    });
    await notifyUser(uid, { title: "T", body: "B", data: { appointment_id: "appt42" } });
    const opts = inApp.create.mock.calls[0][1];
    expect(opts.link).toBe("/cases/appt42");
    expect(opts.appointmentId).toBe("appt42");
  });
});
