import { useState } from "react";
import { CreditCard } from "lucide-react";
import { api } from "../../../utils/api";
import { formatPKR, PAYMENT_STATUS_META } from "../../../utils/payment";

function fmtDateTime(d) {
    return d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
}

// Payment block on an appointment card (admin). Card (Visa / Mastercard) is the
// only payment method. `onChange(payment)` receives the updated payment after
// the admin marks a refund as done.
export default function PaymentInfo({ appointmentId, payment, token, onChange }) {
    const [busy, setBusy] = useState(false);
    const [err,  setErr]  = useState("");

    if (!payment?.required) {
        return <p className="text-sm text-gray-500">No consultation fee for this appointment.</p>;
    }

    const meta = PAYMENT_STATUS_META[payment.status] || { label: payment.status, cls: "bg-gray-100 text-gray-600" };

    async function markRefunded() {
        setBusy(true);
        setErr("");
        try {
            const data = await api.patch(`/api/appointments/admin/${appointmentId}/payment`, { decision: "refunded" }, token);
            onChange?.(data.payment);
        } catch (e) {
            setErr(e.message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
                <span className="text-lg font-bold text-slate-800">{formatPKR(payment.amount)}</span>
                <span className={`px-3 py-1 rounded-full text-xs font-semibold ${meta.cls}`}>{meta.label}</span>
            </div>

            {payment.method === "card" && (
                <div className="flex items-start gap-2 text-sm text-slate-600">
                    <CreditCard size={16} className="mt-0.5 text-slate-400 shrink-0" />
                    <div>
                        <p>{payment.card_brand} •••• {payment.card_last4}
                            {payment.gateway === "sandbox" && <span className="ml-2 text-xs text-amber-700 font-semibold">TEST MODE</span>}
                        </p>
                        <p className="text-xs text-gray-400">Ref {payment.gateway_ref} · {fmtDateTime(payment.paid_at)}</p>
                    </div>
                </div>
            )}

            {payment.status === "unpaid" && payment.due_by && (
                <p className="text-xs text-gray-500">Patient has until {fmtDateTime(payment.due_by)} to pay, then the slot is released.</p>
            )}

            {payment.status === "refund_due" && (
                <button type="button" disabled={busy} onClick={markRefunded}
                    className="px-4 py-2 rounded-lg border border-orange-300 text-orange-800 hover:bg-orange-50 disabled:opacity-50 text-sm font-semibold">
                    {busy ? "Saving…" : `Mark ${formatPKR(payment.amount)} as refunded`}
                </button>
            )}

            {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
    );
}
