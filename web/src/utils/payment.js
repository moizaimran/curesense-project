// Shared helpers for consultation fees & payments.

export function formatPKR(amount) {
    const n = Number(amount) || 0;
    return `Rs ${n.toLocaleString("en-PK")}`;
}

// Label + badge classes for Appointment.payment.status (always shown as text, never color alone)
export const PAYMENT_STATUS_META = {
    not_required: { label: "No fee",                cls: "bg-gray-100 text-gray-600" },
    unpaid:       { label: "Awaiting payment",      cls: "bg-amber-100 text-amber-800" },
    paid:         { label: "Paid by card",          cls: "bg-green-100 text-green-700" },
    verified:     { label: "Payment verified",      cls: "bg-green-100 text-green-700" },
    void:         { label: "Not paid (expired)",    cls: "bg-gray-100 text-gray-600" },
    refund_due:   { label: "Refund due",            cls: "bg-orange-100 text-orange-800" },
    refunded:     { label: "Refunded",              cls: "bg-gray-100 text-gray-600" },
};

// Card (Visa / Mastercard) is the only payment method. The gateway confirms the
// payment; the admin verifies it by approving the appointment.
export function paymentReadyForApproval(payment) {
    return !payment?.required || payment.status === "paid";
}
