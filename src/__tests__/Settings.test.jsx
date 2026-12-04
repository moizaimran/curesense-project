import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { portal, dispatch } = vi.hoisted(() => ({ portal: { user: null }, dispatch: vi.fn() }));
vi.mock("react-redux", () => ({
    useSelector: (select) => select({ auth: { token: "access-token", user: portal.user } }),
    useDispatch: () => dispatch,
}));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../utils/api", () => ({ api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));

import toast from "react-hot-toast";
import { api } from "../utils/api";
import ChangePasswordCard from "../components/settings/ChangePasswordCard";
import NotificationSettings from "../components/settings/NotificationSettings";
import { passwordProblem } from "../utils/passwordRules";

beforeEach(() => {
    vi.clearAllMocks();
    portal.user = { email: "doc@test.com", has_password: true };
});

async function fill(user, { current = "OldPass123", next = "NewPass456", confirm = next } = {}) {
    if (current) await user.type(screen.getByLabelText("Current password"), current);
    if (next) await user.type(screen.getByLabelText("New password"), next);
    if (confirm) await user.type(screen.getByLabelText("Confirm new password"), confirm);
    await user.click(screen.getByRole("button", { name: "Update Password" }));
}

describe("ChangePasswordCard", () => {
    test("sends current + new password and keeps this tab signed in with the new token", async () => {
        const user = userEvent.setup();
        api.post.mockResolvedValue({ message: "Password changed", access_token: "new-access-token" });
        render(<ChangePasswordCard />);
        await fill(user);

        expect(api.post).toHaveBeenCalledWith(
            "/api/auth/me/password",
            { current_password: "OldPass123", new_password: "NewPass456" },
            "access-token",
        );
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ payload: "new-access-token" }));
        expect(toast.success).toHaveBeenCalled();
        expect(screen.getByLabelText("Current password")).toHaveValue("");
    });

    test.each([
        [{ next: "short1" }, "at least 8 characters"],
        [{ next: "onlyletters" }, "include a number"],
        [{ next: "12345678" }, "include a letter"],
        [{ confirm: "Different999" }, "don't match"],
        [{ next: "OldPass123" }, "different from your current"],
    ])("validation %o", async (args, message) => {
        const user = userEvent.setup();
        render(<ChangePasswordCard />);
        await fill(user, args);
        expect(screen.getByRole("alert")).toHaveTextContent(message);
        expect(api.post).not.toHaveBeenCalled();
    });

    test("wrong current password shows the server's message and keeps the token", async () => {
        const user = userEvent.setup();
        api.post.mockRejectedValue(Object.assign(new Error("Your current password is incorrect."), { status: 400 }));
        render(<ChangePasswordCard />);
        await fill(user);
        expect(await screen.findByRole("alert")).toHaveTextContent("Your current password is incorrect.");
        expect(dispatch).not.toHaveBeenCalled();
    });

    test("network failure shows a network message", async () => {
        const user = userEvent.setup();
        api.post.mockRejectedValue(new TypeError("Failed to fetch"));
        render(<ChangePasswordCard />);
        await fill(user);
        expect(await screen.findByRole("alert")).toHaveTextContent(/network error/i);
    });

    test("Google-only accounts are told to use Google instead", () => {
        portal.user = { email: "g@test.com", has_password: false };
        render(<ChangePasswordCard />);
        expect(screen.getByText(/You sign in with Google/)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Update Password" })).not.toBeInTheDocument();
    });

    test("password rule helper matches the backend rule", () => {
        expect(passwordProblem("Abcdefg1")).toBe("");
        expect(passwordProblem("Abcdefgh")).not.toBe("");
        expect(passwordProblem("a1" + "x".repeat(71))).toMatch(/at most 72/);
    });
});

describe("NotificationSettings", () => {
    test("doctor sees their toggles with saved values; toggling saves just that setting", async () => {
        const user = userEvent.setup();
        api.get.mockResolvedValue({ email: { appointment_updates: true, payment_updates: true, messages: false } });
        api.patch.mockResolvedValue({ email: { appointment_updates: true, payment_updates: true, messages: true } });
        render(<NotificationSettings role="doctor" token="t" />);

        const messages = await screen.findByRole("switch", { name: /patient messages/i });
        expect(messages).toHaveAttribute("aria-checked", "false");
        expect(screen.getByRole("switch", { name: /new cases/i })).toHaveAttribute("aria-checked", "true");

        await user.click(messages);
        expect(api.patch).toHaveBeenCalledWith("/api/auth/me/notifications", { email: { messages: true } }, "t");
        expect(messages).toHaveAttribute("aria-checked", "true");
    });

    test("a failed save rolls the toggle back", async () => {
        const user = userEvent.setup();
        api.get.mockResolvedValue({ email: { appointment_updates: true, payment_updates: true, messages: true } });
        api.patch.mockRejectedValue(new Error("Network error"));
        render(<NotificationSettings role="doctor" token="t" />);
        const sw = await screen.findByRole("switch", { name: /new cases/i });
        await user.click(sw);
        expect(await screen.findByRole("switch", { name: /new cases/i })).toHaveAttribute("aria-checked", "true");
        expect(toast.error).toHaveBeenCalled();
    });

    test("admin only sees the payment setting", async () => {
        api.get.mockResolvedValue({ email: { appointment_updates: true, payment_updates: true, messages: true } });
        render(<NotificationSettings role="admin" token="t" />);
        await screen.findByRole("switch", { name: /payments to verify/i });
        expect(screen.getAllByRole("switch")).toHaveLength(1);
    });
});
