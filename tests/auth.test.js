// =============================================================================
// Backend/tests/auth.test.js
//
// Coverage: registration, email verification, login (lockout, enumeration),
// access/refresh tokens (rotation, reuse detection, logout, cookie mode),
// forgot/reset/change password, Google sign-in, staff, assign, /me, and the
// injection / token-forgery defences.
//
// Emails are mocked; the links they would contain are captured so tests can
// follow them like a user clicking in their inbox.
// =============================================================================

jest.mock("../services/emailService", () => ({
  sendVerificationLinkEmail:   jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLinkEmail:  jest.fn().mockResolvedValue(undefined),
  sendPasswordChangedEmail:    jest.fn().mockResolvedValue(true),
  sendDoctorRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendDoctorApprovalEmail:     jest.fn().mockResolvedValue(undefined),
  sendDoctorRejectionEmail:    jest.fn().mockResolvedValue(undefined),
  sendNotificationEmail:       jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/pmdcService", () => ({
  verifyDoctor: jest.fn().mockResolvedValue({ pmdc_found: false, confidence: 0, decision: "manual_review", breakdown: {} }),
}));

const mockVerifyIdToken = jest.fn();
jest.mock("google-auth-library", () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({ verifyIdToken: mockVerifyIdToken })),
}));

process.env.JWT_SECRET           = "test_secret_for_jest_at_least_32_characters_long";
process.env.GOOGLE_CLIENT_ID_WEB = "web-client-id";

const request  = require("supertest");
const mongoose = require("mongoose");
const jwt      = require("jsonwebtoken");
const bcrypt   = require("bcryptjs");

const app = require("../app");
const { connect, closeDatabase, clearDatabase } = require("./mongoTestHelper");

const User                    = require("../models/User");
const RefreshToken            = require("../models/RefreshToken");
const Patient                 = require("../models/Patient");
const DoctorProfile           = require("../models/DoctorProfile");
const emailService            = require("../services/emailService");
const { signAccessToken }     = require("../services/tokenService");

const PASSWORD = "password1";

// ── Helpers ───────────────────────────────────────────────────────────────────

async function createUser({ email, role = "patient", verified = true, password = PASSWORD, ...rest }) {
  let patient_id = null;
  if (role === "patient") {
    const patient = await Patient.create({
      name: "Jane Doe", dob: "1990-05-15", gender: "female",
      contact: { email, phone: "" },
    });
    patient_id = patient._id;
  }
  const user = await User.create({
    name: role === "admin" ? "Admin User" : "Jane Doe",
    email, role, patient_id,
    is_verified:    verified,
    email_verified: verified,
    password_hash:  password ? await bcrypt.hash(password, 4) : null,
    ...rest,
  });
  return { user, token: signAccessToken(user) };
}

const createAdminUser   = () => createUser({ email: "admin@example.com", role: "admin" });
const createPatientUser = () => createUser({ email: "jane@example.com" });

async function createDoctorWithStatus(status) {
  // Email is verified; is_verified (admin approval) follows the profile status
  const { user, token } = await createUser({ email: `doctor-${status}@example.com`, role: "doctor", verified: status === "verified" });
  if (!user.email_verified) await User.updateOne({ _id: user._id }, { email_verified: true });
  const profile = await DoctorProfile.create({
    user_id:                 user._id,
    pmdc_number:             `PMDC-${status.toUpperCase()}-001`,
    name_as_per_cnic:        "Test Doctor",
    father_name_as_per_cnic: "Test Father",
    specialty:               "Cardiology",
    gender:                  "male",
    location:                { city: "Lahore" },
    contact:                 { phone: "0300-0000001", email: user.email },
    status,
  });
  return { user, profile, token };
}

// Token from the most recent emailed link of the given kind
function lastEmailedToken(mockFn) {
  const link = mockFn.mock.calls.at(-1)[1];
  return new URL(link).searchParams.get("token");
}

const login = (email, password = PASSWORD) =>
  request(app).post("/api/auth/login").send({ email, password });

const VALID_PATIENT_BODY = {
  name:     "Jane Doe",
  email:    "jane@example.com",
  password: PASSWORD,
  dob:      "1990-05-15",
  gender:   "female",
};

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeAll(async () => await connect());
afterAll(async () => await closeDatabase());

beforeEach(async () => {
  await clearDatabase();
  jest.clearAllMocks();
});

// =============================================================================
// 1. Patient registration
// =============================================================================
describe("POST /api/auth/register — patient registration", () => {
  test("happy path: 201 with message + email, no session issued", async () => {
    const res = await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/verification link/i);
    expect(res.body.email).toBe(VALID_PATIENT_BODY.email);
    expect(res.body.access_token).toBeUndefined();
  });

  test("creates linked Patient profile in DB", async () => {
    await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    const patient = await Patient.findOne({ "contact.email": "jane@example.com" });
    expect(patient).not.toBeNull();
    expect(patient.name).toBe("Jane Doe");
  });

  test("stores a bcrypt hash (never the password) and starts unverified", async () => {
    await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    const user = await User.findOne({ email: "jane@example.com" }).select("+password_hash +email_verify_token_hash");
    expect(user.password_hash).toMatch(/^\$2[aby]\$/);
    expect(user.password_hash).not.toContain(PASSWORD);
    expect(user.email_verified).toBe(false);
    expect(user.is_verified).toBe(false);
    expect(user.email_verify_token_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  test("emails a verification link whose raw token is not what's stored", async () => {
    await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    const [to, link] = emailService.sendVerificationLinkEmail.mock.calls[0];
    expect(to).toBe("jane@example.com");
    expect(link).toMatch(/\/auth\/verify-email\?token=[a-f0-9]{64}$/);
    const user = await User.findOne({ email: to }).select("+email_verify_token_hash");
    expect(user.email_verify_token_hash).not.toBe(lastEmailedToken(emailService.sendVerificationLinkEmail));
  });

  test("email is stored lowercased", async () => {
    await request(app).post("/api/auth/register").send({ ...VALID_PATIENT_BODY, email: "Jane@Example.COM" });
    expect(await User.findOne({ email: "jane@example.com" })).not.toBeNull();
  });

  test.each([
    ["missing name",   { name: undefined }],
    ["missing dob",    { dob: undefined }],
    ["missing gender", { gender: undefined }],
    ["invalid email",  { email: "not-an-email" }],
    ["no dot after @", { email: "user@nodot" }],
    ["< 8 chars",      { password: "abc123" }],
    ["no digit",       { password: "onlyletters" }],
    ["no letter",      { password: "12345678" }],
    ["> 72 bytes",     { password: "a1" + "x".repeat(71) }],
  ])("%s → 400", async (_label, override) => {
    const res = await request(app).post("/api/auth/register").send({ ...VALID_PATIENT_BODY, ...override });
    expect(res.status).toBe(400);
  });

  test("duplicate verified email → 409", async () => {
    await createPatientUser();
    const res = await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already registered/i);
  });

  test("email used by a doctor account → 409 (never replaced)", async () => {
    await createUser({ email: "jane@example.com", role: "doctor", verified: false });
    const res = await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    expect(res.status).toBe(409);
    expect(await User.countDocuments({ email: "jane@example.com", role: "doctor" })).toBe(1);
  });

  test("abandoned unverified patient sign-up is replaced", async () => {
    await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    const res = await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    expect(res.status).toBe(201);
    expect(await User.countDocuments({ email: "jane@example.com" })).toBe(1);
  });
});

// =============================================================================
// 2. Email verification (link → page → POST)
// =============================================================================
describe("Email verification", () => {
  async function registerAndGetToken() {
    await request(app).post("/api/auth/register").send(VALID_PATIENT_BODY);
    return lastEmailedToken(emailService.sendVerificationLinkEmail);
  }

  test("GET shows a confirm button and does NOT verify (email scanners can't use the token)", async () => {
    const token = await registerAndGetToken();
    const res = await request(app).get(`/auth/verify-email?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain("Confirm my email");
    expect((await User.findOne({ email: "jane@example.com" })).email_verified).toBe(false);
  });

  test("POST verifies the email and marks the patient verified", async () => {
    const token = await registerAndGetToken();
    const res = await request(app).post("/auth/verify-email").type("form").send({ token });
    expect(res.status).toBe(200);
    expect(res.text).toContain("Email verified");
    const user = await User.findOne({ email: "jane@example.com" });
    expect(user.email_verified).toBe(true);
    expect(user.is_verified).toBe(true);
  });

  test("token works only once", async () => {
    const token = await registerAndGetToken();
    await request(app).post("/auth/verify-email").type("form").send({ token });
    const res = await request(app).post("/auth/verify-email").type("form").send({ token });
    expect(res.status).toBe(400);
    expect(res.text).toMatch(/invalid or has expired/i);
  });

  test("expired token is rejected", async () => {
    const token = await registerAndGetToken();
    await User.updateOne({ email: "jane@example.com" }, { email_verify_expires: new Date(Date.now() - 1000) });
    const res = await request(app).post("/auth/verify-email").type("form").send({ token });
    expect(res.status).toBe(400);
    expect((await User.findOne({ email: "jane@example.com" })).email_verified).toBe(false);
  });

  test("malformed token → expired page, no DB lookup needed", async () => {
    const res = await request(app).get("/auth/verify-email?token=<script>alert(1)</script>");
    expect(res.status).toBe(400);
    expect(res.text).not.toContain("<script>alert(1)");
  });

  test("verifying a doctor's email does NOT approve the doctor", async () => {
    const { user } = await createDoctorWithStatus("pending");
    await User.updateOne({ _id: user._id }, { email_verified: false });
    await request(app).post("/api/auth/resend-verification").send({ email: user.email });
    const token = lastEmailedToken(emailService.sendVerificationLinkEmail);

    const res = await request(app).post("/auth/verify-email").type("form").send({ token });
    expect(res.text).toMatch(/waiting for an admin/i);
    const after = await User.findById(user._id);
    expect(after.email_verified).toBe(true);
    expect(after.is_verified).toBe(false);
  });

  test("resend: same response for unknown, verified and unverified emails (no enumeration)", async () => {
    await createPatientUser();
    await createUser({ email: "new@example.com", verified: false });
    const bodies = await Promise.all(["nobody@example.com", "jane@example.com", "new@example.com"].map(
      (email) => request(app).post("/api/auth/resend-verification").send({ email }).then((r) => [r.status, r.body.message]),
    ));
    expect(new Set(bodies.map(JSON.stringify)).size).toBe(1);
    expect(emailService.sendVerificationLinkEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendVerificationLinkEmail.mock.calls[0][0]).toBe("new@example.com");
  });

  test("resend replaces the previous token", async () => {
    const first = await registerAndGetToken();
    await request(app).post("/api/auth/resend-verification").send({ email: "jane@example.com" });
    const res = await request(app).post("/auth/verify-email").type("form").send({ token: first });
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// 3. Login
// =============================================================================
describe("POST /api/auth/login", () => {
  test("returns access + refresh token and the user without secrets", async () => {
    await createPatientUser();
    const res = await login("jane@example.com");
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeTruthy();
    expect(res.body.refresh_token).toMatch(/^[a-f0-9]{64}$/);
    expect(res.body.expires_in).toBe(900);
    expect(res.body.user.email).toBe("jane@example.com");
    expect(res.body.user.has_password).toBe(true);
    for (const secret of ["password_hash", "token_version", "failed_logins", "reset_token_hash", "email_verify_token_hash"])
      expect(res.body.user).not.toHaveProperty(secret);
  });

  test("access token is HS256 with sub/role/tv and expires in 15 minutes", async () => {
    const { user } = await createPatientUser();
    const res = await login("jane@example.com");
    const decoded = jwt.decode(res.body.access_token, { complete: true });
    expect(decoded.header.alg).toBe("HS256");
    expect(decoded.payload).toMatchObject({ sub: String(user._id), role: "patient", tv: 0 });
    expect(decoded.payload.exp - decoded.payload.iat).toBe(900);
  });

  test("refresh token is stored only as a hash", async () => {
    await createPatientUser();
    const res = await login("jane@example.com");
    const row = await RefreshToken.findOne({});
    expect(row.token_hash).not.toBe(res.body.refresh_token);
    expect(await RefreshToken.findOne({ token_hash: res.body.refresh_token })).toBeNull();
  });

  test("email is case-insensitive", async () => {
    await createPatientUser();
    expect((await login("JANE@example.com")).status).toBe(200);
  });

  test("wrong password and unknown email give the identical response", async () => {
    await createPatientUser();
    const wrong   = await login("jane@example.com", "wrongpass1");
    const unknown = await login("nobody@example.com");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  test("unverified email → 403 EMAIL_NOT_VERIFIED, but only with the right password", async () => {
    await createUser({ email: "new@example.com", verified: false });
    const right = await login("new@example.com");
    expect(right.status).toBe(403);
    expect(right.body.code).toBe("EMAIL_NOT_VERIFIED");
    const wrong = await login("new@example.com", "wrongpass1");
    expect(wrong.status).toBe(401);
  });

  test("Google-only account (no password) can't sign in with a password", async () => {
    await createUser({ email: "g@example.com", password: null, google_id: "g-1" });
    const res = await login("g@example.com", "anything1");
    expect(res.status).toBe(401);
  });

  test("5 wrong passwords lock the account for 15 minutes, even for the right password", async () => {
    await createPatientUser();
    for (let i = 0; i < 5; i++) await login("jane@example.com", "wrongpass1");
    const res = await login("jane@example.com");
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("ACCOUNT_LOCKED");
    expect(res.body.error).toMatch(/15 minutes/);
  });

  test("lock expires, and a successful login resets the counter", async () => {
    await createPatientUser();
    for (let i = 0; i < 5; i++) await login("jane@example.com", "wrongpass1");
    await User.updateOne({ email: "jane@example.com" }, { locked_until: new Date(Date.now() - 1000) });
    expect((await login("jane@example.com")).status).toBe(200);
    const user = await User.findOne({ email: "jane@example.com" }).select("+failed_logins +locked_until");
    expect(user.failed_logins).toBe(0);
    expect(user.locked_until).toBeNull();
  });

  test("NoSQL operator injection is rejected", async () => {
    await createPatientUser();
    const res = await request(app).post("/api/auth/login").send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.access_token).toBeUndefined();
  });

  test("non-string fields → 400", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: ["jane@example.com"], password: 12345678 });
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// 4. Access tokens on protected routes
// =============================================================================
describe("Access token verification (protect)", () => {
  test("valid token → 200", async () => {
    const { token } = await createPatientUser();
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("jane@example.com");
    expect(res.body).not.toHaveProperty("password_hash");
  });

  test("no token → 401", async () => {
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
  });

  test("garbage token → 401", async () => {
    const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer not.a.real.token");
    expect(res.status).toBe(401);
  });

  test("expired token → 401", async () => {
    const { user } = await createPatientUser();
    const expired = jwt.sign({ sub: String(user._id), tv: 0, exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${expired}`)).status).toBe(401);
  });

  test("token signed with another secret → 401", async () => {
    const { user } = await createPatientUser();
    const forged = jwt.sign({ sub: String(user._id), tv: 0 }, "attacker-secret-attacker-secret-1234");
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${forged}`)).status).toBe(401);
  });

  test("alg:none token → 401", async () => {
    const { user } = await createAdminUser();
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const none = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: String(user._id), role: "admin", tv: 0 })}.`;
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${none}`)).status).toBe(401);
  });

  test("tampered payload (role changed) → 401", async () => {
    const { token } = await createPatientUser();
    const [h, p, s] = token.split(".");
    const payload = JSON.parse(Buffer.from(p, "base64url"));
    payload.role = "admin";
    const tampered = `${h}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${s}`;
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${tampered}`)).status).toBe(401);
  });

  test("token for a deleted user → 401", async () => {
    const { user, token } = await createPatientUser();
    await User.deleteOne({ _id: user._id });
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status).toBe(401);
  });

  test("bumping token_version revokes existing tokens", async () => {
    const { user, token } = await createPatientUser();
    await User.updateOne({ _id: user._id }, { $inc: { token_version: 1 } });
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status).toBe(401);
  });
});

// =============================================================================
// 5. Refresh tokens
// =============================================================================
describe("POST /api/auth/refresh", () => {
  async function loggedIn() {
    await createPatientUser();
    return (await login("jane@example.com")).body;
  }
  const refresh = (refresh_token) => request(app).post("/api/auth/refresh").send({ refresh_token });

  test("returns a new access token and a rotated refresh token", async () => {
    const session = await loggedIn();
    const res = await refresh(session.refresh_token);
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeTruthy();
    expect(res.body.refresh_token).not.toBe(session.refresh_token);
    expect(res.body.user.email).toBe("jane@example.com");
  });

  test("reusing an old refresh token (after the grace window) revokes the whole session", async () => {
    const session = await loggedIn();
    const second = (await refresh(session.refresh_token)).body;
    await RefreshToken.updateMany({ revoke_reason: "rotated" }, { revoked_at: new Date(Date.now() - 60 * 1000) });

    expect((await refresh(session.refresh_token)).status).toBe(401);   // stolen token replayed
    expect((await refresh(second.refresh_token)).status).toBe(401);    // legitimate holder is also signed out
  });

  test("two tabs refreshing at once with the same token both succeed", async () => {
    const session = await loggedIn();
    const [a, b] = await Promise.all([refresh(session.refresh_token), refresh(session.refresh_token)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
  });

  test("unknown / malformed refresh token → 401", async () => {
    expect((await refresh("a".repeat(64))).status).toBe(401);
    expect((await refresh({ $ne: null })).status).toBe(400);
    expect((await refresh(undefined)).status).toBe(401);
  });

  test("expired refresh token → 401", async () => {
    const session = await loggedIn();
    await RefreshToken.updateMany({}, { expires_at: new Date(Date.now() - 1000) });
    expect((await refresh(session.refresh_token)).status).toBe(401);
  });

  test("logout revokes the refresh token", async () => {
    const session = await loggedIn();
    const out = await request(app).post("/api/auth/logout").send({ refresh_token: session.refresh_token });
    expect(out.status).toBe(200);
    expect((await refresh(session.refresh_token)).status).toBe(401);
  });

  test("logout with an unknown token still succeeds", async () => {
    expect((await request(app).post("/api/auth/logout").send({ refresh_token: "b".repeat(64) })).status).toBe(200);
  });
});

// =============================================================================
// 6. Cookie mode (web portal)
// =============================================================================
describe("Cookie mode (X-Auth-Mode: cookie)", () => {
  test("login sets an httpOnly SameSite=Strict cookie and omits the token from the body", async () => {
    await createPatientUser();
    const res = await request(app).post("/api/auth/login").set("X-Auth-Mode", "cookie")
      .send({ email: "jane@example.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.refresh_token).toBeUndefined();
    const cookie = res.headers["set-cookie"][0];
    expect(cookie).toMatch(/^cs_refresh=[a-f0-9]{64};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/auth/);
  });

  test("refresh reads the cookie and rotates it; logout clears it", async () => {
    await createPatientUser();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").set("X-Auth-Mode", "cookie").send({ email: "jane@example.com", password: PASSWORD });

    const r = await agent.post("/api/auth/refresh").set("X-Auth-Mode", "cookie");
    expect(r.status).toBe(200);
    expect(r.body.access_token).toBeTruthy();
    expect(r.body.refresh_token).toBeUndefined();

    const out = await agent.post("/api/auth/logout").set("X-Auth-Mode", "cookie");
    expect(out.headers["set-cookie"][0]).toMatch(/cs_refresh=;/);
    expect((await agent.post("/api/auth/refresh").set("X-Auth-Mode", "cookie")).status).toBe(401);
  });

  test("the cookie is ignored without the X-Auth-Mode header (blocks cross-site form posts)", async () => {
    await createPatientUser();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").set("X-Auth-Mode", "cookie").send({ email: "jane@example.com", password: PASSWORD });
    expect((await agent.post("/api/auth/refresh")).status).toBe(401);
  });
});

// =============================================================================
// 7. Forgot / reset password
// =============================================================================
describe("Forgot and reset password", () => {
  async function requestReset(email = "jane@example.com") {
    await request(app).post("/api/auth/forgot-password").send({ email });
    return lastEmailedToken(emailService.sendPasswordResetLinkEmail);
  }
  const resetVia = (token, password, confirm = password) =>
    request(app).post("/auth/reset-password").type("form").send({ token, password, confirm });

  test("same response whether or not the email exists", async () => {
    await createPatientUser();
    const a = await request(app).post("/api/auth/forgot-password").send({ email: "jane@example.com" });
    const b = await request(app).post("/api/auth/forgot-password").send({ email: "nobody@example.com" });
    expect(a.status).toBe(200);
    expect(a.body).toEqual(b.body);
    expect(emailService.sendPasswordResetLinkEmail).toHaveBeenCalledTimes(1);
  });

  test("link page shows a form without using the token", async () => {
    await createPatientUser();
    const token = await requestReset();
    const res = await request(app).get(`/auth/reset-password?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain("Choose a new password");
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  test("reset sets the new password, signs out every device and sends an alert", async () => {
    await createPatientUser();
    const session = (await login("jane@example.com")).body;
    const token = await requestReset();

    const res = await resetVia(token, "newpass123");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Password reset");

    expect((await login("jane@example.com")).status).toBe(401);
    expect((await login("jane@example.com", "newpass123")).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${session.access_token}`)).status).toBe(401);
    expect((await request(app).post("/api/auth/refresh").send({ refresh_token: session.refresh_token })).status).toBe(401);
    expect(emailService.sendPasswordChangedEmail).toHaveBeenCalled();
  });

  test("reset token works only once", async () => {
    await createPatientUser();
    const token = await requestReset();
    await resetVia(token, "newpass123");
    const res = await resetVia(token, "another123");
    expect(res.status).toBe(400);
    expect((await login("jane@example.com", "newpass123")).status).toBe(200);
  });

  test("expired reset token is rejected", async () => {
    await createPatientUser();
    const token = await requestReset();
    await User.updateOne({ email: "jane@example.com" }, { reset_expires: new Date(Date.now() - 1000) });
    expect((await resetVia(token, "newpass123")).status).toBe(400);
  });

  test("a newer reset request invalidates the older link", async () => {
    await createPatientUser();
    const first = await requestReset();
    await requestReset();
    expect((await resetVia(first, "newpass123")).status).toBe(400);
  });

  test("weak password re-shows the form; token stays usable", async () => {
    await createPatientUser();
    const token = await requestReset();
    const weak = await resetVia(token, "short");
    expect(weak.status).toBe(400);
    expect(weak.text).toMatch(/8–72 characters/);
    expect((await resetVia(token, "newpass123")).status).toBe(200);
  });

  test("mismatched confirmation re-shows the form", async () => {
    await createPatientUser();
    const token = await requestReset();
    const res = await resetVia(token, "newpass123", "different123");
    expect(res.status).toBe(400);
    expect(res.text).toMatch(/don't match|don&#39;t match/);
  });

  test("reset also clears a lockout and verifies the email", async () => {
    await createUser({ email: "new@example.com", verified: false });
    for (let i = 0; i < 5; i++) await login("new@example.com", "wrongpass1");
    const token = await requestReset("new@example.com");
    await resetVia(token, "newpass123");
    expect((await login("new@example.com", "newpass123")).status).toBe(200);
  });
});

// =============================================================================
// 8. Change password (signed in)
// =============================================================================
describe("POST /api/auth/me/password", () => {
  test("changes the password, keeps this device signed in, signs out others", async () => {
    await createPatientUser();
    const other = (await login("jane@example.com")).body;
    const mine  = (await login("jane@example.com")).body;

    const res = await request(app).post("/api/auth/me/password")
      .set("Authorization", `Bearer ${mine.access_token}`)
      .send({ current_password: PASSWORD, new_password: "newpass123" });
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeTruthy();
    expect(res.body.refresh_token).toBeTruthy();

    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${res.body.access_token}`)).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${other.access_token}`)).status).toBe(401);
    expect((await request(app).post("/api/auth/refresh").send({ refresh_token: other.refresh_token })).status).toBe(401);
    expect((await login("jane@example.com", "newpass123")).status).toBe(200);
    expect(emailService.sendPasswordChangedEmail).toHaveBeenCalled();
  });

  test("wrong current password → 400 (not 401, so the client doesn't sign out)", async () => {
    const { token } = await createPatientUser();
    const res = await request(app).post("/api/auth/me/password").set("Authorization", `Bearer ${token}`)
      .send({ current_password: "wrongpass1", new_password: "newpass123" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/current password is incorrect/i);
  });

  test("weak or unchanged new password → 400", async () => {
    const { token } = await createPatientUser();
    const send = (new_password) => request(app).post("/api/auth/me/password").set("Authorization", `Bearer ${token}`)
      .send({ current_password: PASSWORD, new_password });
    expect((await send("short")).status).toBe(400);
    expect((await send(PASSWORD)).status).toBe(400);
  });

  test("Google-only account → 400", async () => {
    const { token } = await createUser({ email: "g@example.com", password: null, google_id: "g-1" });
    const res = await request(app).post("/api/auth/me/password").set("Authorization", `Bearer ${token}`)
      .send({ current_password: "anything1", new_password: "newpass123" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Google/);
  });
});

// =============================================================================
// 9. Google sign-in
// =============================================================================
describe("POST /api/auth/google", () => {
  const googlePayload = (over = {}) => ({
    getPayload: () => ({ email: "g@example.com", email_verified: true, name: "G User", sub: "google-123", ...over }),
  });

  test("new user (mobile) → patient account + session", async () => {
    mockVerifyIdToken.mockResolvedValue(googlePayload());
    const res = await request(app).post("/api/auth/google").send({ id_token: "tok" });
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeTruthy();
    expect(res.body.user.role).toBe("patient");
    expect(res.body.user.profile_complete).toBe(false);
    expect(res.body.user.has_password).toBe(false);
    expect(mockVerifyIdToken.mock.calls[0][0].audience).toEqual(["web-client-id"]);
  });

  test("web portal (create_if_missing:false) never creates an account", async () => {
    mockVerifyIdToken.mockResolvedValue(googlePayload());
    const res = await request(app).post("/api/auth/google").send({ id_token: "tok", create_if_missing: false });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("NO_ACCOUNT");
    expect(await User.countDocuments({})).toBe(0);
  });

  test("existing account is linked and signed in", async () => {
    const { user } = await createDoctorWithStatus("verified");
    mockVerifyIdToken.mockResolvedValue(googlePayload({ email: user.email }));
    const res = await request(app).post("/api/auth/google").send({ id_token: "tok", create_if_missing: false });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("doctor");
    expect((await User.findById(user._id)).google_id).toBe("google-123");
  });

  test("pending doctor gets no session via Google and is not approved by it", async () => {
    const { user } = await createDoctorWithStatus("pending");
    mockVerifyIdToken.mockResolvedValue(googlePayload({ email: user.email }));
    const res = await request(app).post("/api/auth/google").send({ id_token: "tok" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PENDING_APPROVAL");
    expect(res.body.access_token).toBeUndefined();
    expect((await User.findById(user._id)).is_verified).toBe(false);
  });

  test("token for another app (wrong audience) → 401", async () => {
    mockVerifyIdToken.mockRejectedValue(new Error("Wrong recipient, payload audience != requiredAudience"));
    const res = await request(app).post("/api/auth/google").send({ id_token: "tok" });
    expect(res.status).toBe(401);
  });

  test("unverified Google email → 400", async () => {
    mockVerifyIdToken.mockResolvedValue(googlePayload({ email_verified: false }));
    expect((await request(app).post("/api/auth/google").send({ id_token: "tok" })).status).toBe(400);
  });

  test("email already linked to a different Google account → 409", async () => {
    await createUser({ email: "g@example.com", google_id: "someone-else" });
    mockVerifyIdToken.mockResolvedValue(googlePayload());
    expect((await request(app).post("/api/auth/google").send({ id_token: "tok" })).status).toBe(409);
  });
});

// =============================================================================
// 10. Admin staff creation
// =============================================================================
describe("POST /api/auth/staff — admin only", () => {
  const staffBody = { name: "Admin 2", email: "admin2@example.com", password: PASSWORD, role: "admin" };

  test("patient role → 403", async () => {
    const { token } = await createPatientUser();
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`).send(staffBody);
    expect(res.status).toBe(403);
  });

  test("unauthenticated → 401", async () => {
    expect((await request(app).post("/api/auth/staff").send(staffBody)).status).toBe(401);
  });

  test("admin creates an admin who can sign in immediately", async () => {
    const { token } = await createAdminUser();
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`).send(staffBody);
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("admin");
    expect((await login("admin2@example.com")).status).toBe(200);
  });

  test("doctor role via /staff → 400 (doctors must self-register)", async () => {
    const { token } = await createAdminUser();
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`)
      .send({ ...staffBody, role: "doctor" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/self-register/i);
  });

  test("role 'patient' not allowed → 400", async () => {
    const { token } = await createAdminUser();
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`)
      .send({ ...staffBody, role: "patient" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/role/i);
  });

  test("duplicate email → 409", async () => {
    const { token } = await createAdminUser();
    await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`).send(staffBody);
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`).send(staffBody);
    expect(res.status).toBe(409);
  });

  test("weak password → 400", async () => {
    const { token } = await createAdminUser();
    const res = await request(app).post("/api/auth/staff").set("Authorization", `Bearer ${token}`)
      .send({ ...staffBody, password: "abc" });
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// 11. Patient-doctor assignment
// =============================================================================
describe("POST /api/auth/assign — admin only", () => {
  async function buildAssignScenario() {
    const { token } = await createAdminUser();
    const { user: doctorUser } = await createDoctorWithStatus("verified");
    const patient = await Patient.create({
      name: "Test Patient", dob: new Date("1990-01-01"), gender: "male",
      contact: { email: "p@test.com" },
    });
    return { token, doctorUser, patient };
  }

  test("admin assigns patient to doctor → 200", async () => {
    const { token, doctorUser, patient } = await buildAssignScenario();
    const res = await request(app).post("/api/auth/assign").set("Authorization", `Bearer ${token}`)
      .send({ doctor_user_id: doctorUser._id, patient_id: patient._id });
    expect(res.status).toBe(200);
    expect(res.body.assignment.status).toBe("active");
  });

  test("duplicate active assignment → 409", async () => {
    const { token, doctorUser, patient } = await buildAssignScenario();
    const body = { doctor_user_id: doctorUser._id, patient_id: patient._id };
    await request(app).post("/api/auth/assign").set("Authorization", `Bearer ${token}`).send(body);
    const res = await request(app).post("/api/auth/assign").set("Authorization", `Bearer ${token}`).send(body);
    expect(res.status).toBe(409);
  });

  test("patient role cannot assign → 403", async () => {
    const { token } = await createPatientUser();
    const res = await request(app).post("/api/auth/assign").set("Authorization", `Bearer ${token}`)
      .send({ doctor_user_id: new mongoose.Types.ObjectId(), patient_id: new mongoose.Types.ObjectId() });
    expect(res.status).toBe(403);
  });

  test("missing fields → 400", async () => {
    const { token } = await createAdminUser();
    const res = await request(app).post("/api/auth/assign").set("Authorization", `Bearer ${token}`)
      .send({ doctor_user_id: new mongoose.Types.ObjectId() });
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// 12. Doctor registration + login
// =============================================================================
describe("Doctor sign-up → verify → login", () => {
  test("registered doctor must verify email, then waits for admin approval before getting a session", async () => {
    const reg = await request(app).post("/api/doctors/register").send({
      firstName: "Sara", lastName: "Ahmed", email: "Sara@Example.com", phone: "03001234567",
      password: PASSWORD, confirmPassword: PASSWORD, pmdc_number: "PMDC-9", specialty: "Cardiologist",
      gender: "female", city: "Lahore", name_as_per_cnic: "Sara Ahmed", father_name_as_per_cnic: "Ahmed Khan",
    });
    expect(reg.status).toBe(201);
    expect((await login("sara@example.com")).body.code).toBe("EMAIL_NOT_VERIFIED");

    await new Promise((r) => setImmediate(r)); // verification email is fire-and-forget
    const token = lastEmailedToken(emailService.sendVerificationLinkEmail);
    await request(app).post("/auth/verify-email").type("form").send({ token });

    const pending = await login("sara@example.com");
    expect(pending.status).toBe(403);
    expect(pending.body.code).toBe("PENDING_APPROVAL");
    expect(pending.body.access_token).toBeUndefined();

    await DoctorProfile.updateOne({}, { status: "verified" });
    const res = await login("sara@example.com");
    expect(res.status).toBe(200);
    expect(res.body.user.doctor_profile.status).toBe("verified");
  });
});

// =============================================================================
// 13. Unapproved doctors get no API access
// =============================================================================
describe("Doctor approval gate", () => {
  test.each([
    ["pending",  "PENDING_APPROVAL", /pending admin verification/i],
    ["rejected", "ACCOUNT_REJECTED", /not approved/i],
  ])("%s doctor can't sign in", async (status, code, message) => {
    await createDoctorWithStatus(status);
    const res = await login(`doctor-${status}@example.com`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(code);
    expect(res.body.error).toMatch(message);
    expect(res.body.access_token).toBeUndefined();
    expect(await RefreshToken.countDocuments({})).toBe(0);
  });

  test("wrong password for a pending doctor still says invalid credentials (no status leak)", async () => {
    await createDoctorWithStatus("pending");
    const res = await login("doctor-pending@example.com", "wrongpass1");
    expect(res.status).toBe(401);
    expect(res.body.code).toBeUndefined();
  });

  test.each(["pending", "rejected"])("a token held by a %s doctor is refused on doctor routes", async (status) => {
    const { token } = await createDoctorWithStatus(status);
    for (const path of ["/api/doctors/me/profile", "/api/appointments/doctor", "/api/auth/me"]) {
      const res = await request(app).get(path).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe(status === "pending" ? "PENDING_APPROVAL" : "ACCOUNT_REJECTED");
    }
  });

  test("approved doctor has normal access", async () => {
    const { token } = await createDoctorWithStatus("verified");
    const res = await request(app).get("/api/doctors/me/profile").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  test("doctor whose approval is withdrawn loses access immediately, and can't refresh", async () => {
    const { profile } = await createDoctorWithStatus("verified");
    const session = (await login("doctor-verified@example.com")).body;
    await DoctorProfile.updateOne({ _id: profile._id }, { status: "rejected" });

    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${session.access_token}`);
    expect(me.status).toBe(403);
    const refreshed = await request(app).post("/api/auth/refresh").send({ refresh_token: session.refresh_token });
    expect(refreshed.status).toBe(403);
    expect(refreshed.body.code).toBe("ACCOUNT_REJECTED");
  });

  test("patients and admins are unaffected", async () => {
    const { token: p } = await createPatientUser();
    const { token: a } = await createAdminUser();
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${p}`)).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${a}`)).status).toBe(200);
  });
});
