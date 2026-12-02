// =============================================================================
// Backend/tests/passwordChanged.test.js — POST /api/auth/me/password-changed
//   security alert email after a password change in Settings
// =============================================================================

process.env.JWT_SECRET = "test_secret_for_jest";

const request  = require("supertest");
const jwt      = require("jsonwebtoken");
const mongoose = require("mongoose");
const { getAuth } = require("firebase-admin/auth");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");
const User         = require("../models/User");
const emailService = require("../services/emailService");

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());
afterEach(async () => { await clearDatabase(); jest.restoreAllMocks(); });

const auth = (id) => `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "1d" })}`;
const call = (u) => request(app).post("/api/auth/me/password-changed").set("Authorization", auth(u._id));

async function doctor() {
  const id = new mongoose.Types.ObjectId();
  return User.create({ _id: id, name: "Dr. Sara", email: "sara@t.com", role: "doctor", provider_uid: id.toString() });
}
const firebaseChangedAt = (date) =>
  getAuth().getUser.mockResolvedValueOnce({ uid: "x", tokensValidAfterTime: date.toUTCString() });

describe("password changed alert", () => {
  test("recent change → one email to the account owner", async () => {
    const spy = jest.spyOn(emailService, "sendPasswordChangedEmail").mockResolvedValue(true);
    const u = await doctor();
    firebaseChangedAt(new Date());

    const res = await call(u);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: true, message: "Alert email sent" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe("sara@t.com");
    expect(spy.mock.calls[0][1]).toMatchObject({ name: "Dr. Sara", when: expect.stringContaining("PKT") });
  });

  test("the same change is only announced once", async () => {
    const spy = jest.spyOn(emailService, "sendPasswordChangedEmail").mockResolvedValue(true);
    const u = await doctor();
    const at = new Date(Math.floor(Date.now() / 1000) * 1000);
    firebaseChangedAt(at);
    await call(u);
    firebaseChangedAt(at);
    const again = await call(u);
    expect(again.body.sent).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("no recent change in Firebase → 400, no email", async () => {
    const spy = jest.spyOn(emailService, "sendPasswordChangedEmail").mockResolvedValue(true);
    const u = await doctor();
    firebaseChangedAt(new Date(Date.now() - 60 * 60 * 1000));
    const res = await call(u);
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test("an SMTP failure doesn't fail the request", async () => {
    jest.spyOn(emailService, "sendPasswordChangedEmail").mockRejectedValue(new Error("SMTP down"));
    const u = await doctor();
    firebaseChangedAt(new Date());
    const res = await call(u);
    expect(res.status).toBe(200);
    expect(res.body.sent).toBe(false);
  });

  test("login required", async () => {
    expect((await request(app).post("/api/auth/me/password-changed")).status).toBe(401);
  });
});
