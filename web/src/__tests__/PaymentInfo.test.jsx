import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PaymentInfo from "../components/admin/Appointments/PaymentInfo";
import { paymentReadyForApproval } from "../utils/payment";

vi.mock("../utils/api", () => ({ api: { patch: vi.fn() } }));
import { api } from "../utils/api";

beforeEach(() => vi.clearAllMocks());

const base = { required: true, amount: 1500, currency: "PKR" };

describe("PaymentInfo", () => {
    test("free appointment", () => {
        render(<PaymentInfo appointmentId="a1" payment={{ required: false, status: "not_required" }} token="t" />);
        expect(screen.getByText("No consultation fee for this appointment.")).toBeInTheDocument();
    });

    test("card payment shows brand, last 4 and test-mode flag", () => {
        render(<PaymentInfo appointmentId="a1" token="t" payment={{
            ...base, status: "paid", method: "card", card_brand: "Visa", card_last4: "4242",
            gateway: "sandbox", gateway_ref: "SBX-ABC", paid_at: "2026-11-22T10:00:00Z",
        }} />);
        expect(screen.getByText("Rs 1,500")).toBeInTheDocument();
        expect(screen.getByText("Paid by card")).toBeInTheDocument();
        expect(screen.getByText(/Visa •••• 4242/)).toBeInTheDocument();
        expect(screen.getByText("TEST MODE")).toBeInTheDocument();
    });

    test("card only: no wallet transaction IDs and no 'reject payment' action", () => {
        render(<PaymentInfo appointmentId="a1" token="t" payment={{ ...base, status: "unpaid", due_by: "2026-11-22T10:30:00Z" }} />);
        expect(screen.getByText("Awaiting payment")).toBeInTheDocument();
        expect(screen.queryByText(/TID|EasyPaisa|JazzCash/)).toBeNull();
        expect(screen.queryByRole("button", { name: /reject payment/i })).toBeNull();
    });

    test("refund_due offers 'mark as refunded'", async () => {
        const user = userEvent.setup();
        api.patch.mockResolvedValue({ payment: { ...base, status: "refunded" } });
        render(<PaymentInfo appointmentId="a1" token="t" payment={{ ...base, status: "refund_due", method: "card", card_brand: "Visa", card_last4: "4242" }} />);
        await user.click(screen.getByRole("button", { name: "Mark Rs 1,500 as refunded" }));
        expect(api.patch).toHaveBeenCalledWith("/api/appointments/admin/a1/payment", { decision: "refunded" }, "t");
    });
});

describe("paymentReadyForApproval", () => {
    test.each([
        [{ required: false }, true],
        [{ required: true, status: "paid" }, true],
        [{ required: true, status: "verified" }, false], // already approved
        [{ required: true, status: "unpaid" }, false],
        [undefined, true],
    ])("%o → %s", (payment, expected) => {
        expect(paymentReadyForApproval(payment)).toBe(expected);
    });
});
