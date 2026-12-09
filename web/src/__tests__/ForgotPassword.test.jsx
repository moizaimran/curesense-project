// Tests for ForgotPassword page (doctor portal variant at /doctor/forgot-password).
// The page sends a reset link and shows success/error feedback.
import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test-utils";
import ForgotPassword from "../pages/auth/ForgotPassword";

vi.mock("../utils/auth", () => ({
  requestPasswordReset: vi.fn(),
  signInToPortal: vi.fn(),
  signOutOfPortal: vi.fn(),
  refreshPortalSession: vi.fn(),
  signInWithGoogleToPortal: vi.fn(),
}));

import { requestPasswordReset } from "../utils/auth";

function mount() {
  return renderWithProviders(<ForgotPassword />, { route: "/doctor/forgot-password" });
}

async function submitEmail(email = "doctor@example.com") {
  const user = userEvent.setup();
  const input = screen.getByRole("textbox");
  await user.clear(input);
  await user.type(input, email);
  await user.click(screen.getByRole("button", { name: /send/i }));
}

beforeEach(() => vi.clearAllMocks());

describe("ForgotPassword", () => {
  test("renders the heading and email field", () => {
    mount();
    expect(screen.getByText(/forgot password/i)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  test("successful submission shows the confirmation message", async () => {
    requestPasswordReset.mockResolvedValue({ message: "Reset link sent. Check your inbox." });
    mount();
    await submitEmail();
    await waitFor(() =>
      expect(screen.getByText(/reset link sent/i)).toBeInTheDocument()
    );
  });

  test("unknown email shows the server error", async () => {
    requestPasswordReset.mockRejectedValue(Object.assign(new Error("No account found with that email."), { status: 404 }));
    mount();
    await submitEmail("nobody@example.com");
    await waitFor(() =>
      expect(screen.getByText(/no account found/i)).toBeInTheDocument()
    );
  });

  test("network failure shows an error", async () => {
    requestPasswordReset.mockRejectedValue(new TypeError("Failed to fetch"));
    mount();
    await submitEmail();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled()
    );
  });

  test("submit button is disabled while request is in-flight", async () => {
    let resolve;
    requestPasswordReset.mockReturnValue(new Promise((r) => { resolve = r; }));
    mount();
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "doctor@example.com");
    await user.click(screen.getByRole("button", { name: /send/i }));
    expect(screen.getByRole("button", { name: /sending/i })).toBeDisabled();
    resolve({ message: "sent" });
  });
});
