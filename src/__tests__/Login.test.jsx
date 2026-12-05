// =============================================================================
// Login.test.jsx — unified /login page (Doctor | Admin toggle)
//
// Sign-in posts to /api/auth/login; the access token is kept in the auth slice
// (memory only) and the refresh token arrives as an httpOnly cookie, so it never
// reaches this code. Role and doctor-approval checks happen after sign-in.
// =============================================================================

import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test-utils";
import Login from "../pages/auth/Login";

vi.mock("../utils/api", () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

const mockNavigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});

import { api } from "../utils/api";

const DOCTOR = {
  id: "abc", name: "Dr Test", email: "doctor@example.com", role: "doctor",
  doctor_profile: { id: "dp1", status: "verified", specialty: "Cardiologist" },
};

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockImplementation(async (path) => (path === "/api/auth/logout" ? { message: "Signed out" } : undefined));
});

function mountLogin(routerState = {}) {
  return renderWithProviders(<Login />, {
    route: "/login",
    routerState,
    initialState: { auth: { token: null, user: null, loading: false, error: null } },
  });
}

function loginReturns(result) {
  api.post.mockImplementation(async (path) => {
    if (path === "/api/auth/login") {
      if (result instanceof Error) throw result;
      return result;
    }
    return { message: "Signed out" };
  });
}

async function fillAndSubmit(email = "doctor@example.com", password = "password1") {
  const user = userEvent.setup();
  await user.type(screen.getByPlaceholderText(/@/), email);
  await user.type(screen.getByPlaceholderText("Enter your password"), password);
  await user.click(screen.getByRole("button", { name: /^sign in$/i }));
}

describe("Login — doctor", () => {
  test("stores the access token and user, then opens the doctor dashboard", async () => {
    loginReturns({ access_token: "access.jwt", expires_in: 900, user: DOCTOR });
    const { store } = mountLogin();
    await fillAndSubmit();

    await waitFor(() => expect(store.getState().auth.token).toBe("access.jwt"));
    expect(store.getState().auth.user.doctor_profile.id).toBe("dp1");
    expect(api.post).toHaveBeenCalledWith("/api/auth/login", { email: "doctor@example.com", password: "password1" });
    expect(mockNavigate).toHaveBeenCalledWith("/");
  });

  test("a patient account is rejected and signed out", async () => {
    loginReturns({ access_token: "access.jwt", user: { ...DOCTOR, role: "patient", doctor_profile: null } });
    const { store } = mountLogin();
    await fillAndSubmit();

    expect(await screen.findByText(/doctors only/i)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/api/auth/logout");
    expect(store.getState().auth.token).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("pending doctor is told to wait for approval", async () => {
    loginReturns({ access_token: "access.jwt", user: { ...DOCTOR, doctor_profile: { ...DOCTOR.doctor_profile, status: "pending" } } });
    mountLogin();
    await fillAndSubmit();
    expect(await screen.findByText(/pending admin verification/i)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/api/auth/logout");
  });

  test("server refusing an unapproved doctor (403 PENDING_APPROVAL) shows its message, not the verify-email page", async () => {
    loginReturns(httpError(403, "Your account is pending admin verification of your PMDC registration. You will receive an email once approved.", "PENDING_APPROVAL"));
    mountLogin();
    await fillAndSubmit();
    expect(await screen.findByText(/pending admin verification of your PMDC/i)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("wrong password shows the server's message", async () => {
    loginReturns(httpError(401, "Invalid email or password"));
    mountLogin();
    await fillAndSubmit();
    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
  });

  test("locked account shows the lockout message", async () => {
    loginReturns(httpError(429, "Too many failed sign-in attempts. Try again in 15 minutes.", "ACCOUNT_LOCKED"));
    mountLogin();
    await fillAndSubmit();
    expect(await screen.findByText(/try again in 15 minutes/i)).toBeInTheDocument();
  });

  test("unverified email resends the link and opens the verify page", async () => {
    loginReturns(httpError(403, "Email not verified. Please click the link in your inbox.", "EMAIL_NOT_VERIFIED"));
    mountLogin();
    await fillAndSubmit();
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith("/doctor/verify-email", { state: { email: "doctor@example.com" } }),
    );
    expect(api.post).toHaveBeenCalledWith("/api/doctors/resend-verification", { email: "doctor@example.com" });
  });

  test("server unreachable shows a network message", async () => {
    loginReturns(new TypeError("Failed to fetch"));
    mountLogin();
    await fillAndSubmit();
    expect(await screen.findByText(/network error/i)).toBeInTheDocument();
  });
});

describe("Login — admin", () => {
  test("admin tab signs in to /admin", async () => {
    loginReturns({ access_token: "admin.jwt", user: { id: "a1", email: "admin@example.com", role: "admin" } });
    const user = userEvent.setup();
    const { store } = mountLogin();
    await user.click(screen.getByRole("button", { name: "Admin" }));
    await fillAndSubmit("admin@example.com");

    await waitFor(() => expect(store.getState().auth.token).toBe("admin.jwt"));
    expect(mockNavigate).toHaveBeenCalledWith("/admin");
  });

  test("a doctor can't sign in on the admin tab", async () => {
    loginReturns({ access_token: "access.jwt", user: DOCTOR });
    const user = userEvent.setup();
    mountLogin();
    await user.click(screen.getByRole("button", { name: "Admin" }));
    await fillAndSubmit();
    expect(await screen.findByText(/admins only/i)).toBeInTheDocument();
  });
});

describe("Login — page", () => {
  test("post-signup banner is shown", () => {
    mountLogin({ registered: true });
    expect(screen.getByText(/pending admin verification/i)).toBeInTheDocument();
  });

  test("signup and forgot-password links are present", () => {
    mountLogin();
    expect(screen.getByRole("link", { name: /create an account/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /forgot password/i })).toBeInTheDocument();
  });
});
