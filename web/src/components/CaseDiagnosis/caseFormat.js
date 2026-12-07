// Formatting helpers and status labels for the doctor's case page (pages/CaseDiagnosis.jsx).

export function calcAge(dob) {
    if (!dob) return "—";

    return Math.floor(
        (Date.now() - new Date(dob)) /
            (1000 * 60 * 60 * 24 * 365.25)
    );
}

export function fmtDate(iso) {
    if (!iso) return "—";

    return new Date(iso).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
    });
}

export function fmtDateTime(iso) {
    if (!iso) return "—";

    return new Date(iso).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}


// ─────────────────────────────────────────────────────────────────────────────
// Appointment status
// ─────────────────────────────────────────────────────────────────────────────

export const STATUS_META = {
    pending_admin_review: {
        label: "Pending Review",
        cls: "bg-yellow-100 text-yellow-700",
    },

    confirmed: {
        label: "Ongoing",
        cls: "bg-blue-100 text-blue-700",
    },

    completed: {
        label: "Completed",
        cls: "bg-green-100 text-green-700",
    },

    cancelled: {
        label: "Cancelled",
        cls: "bg-red-100 text-red-700",
    },

    rejected: {
        label: "Rejected",
        cls: "bg-red-100 text-red-700",
    },

    no_show: {
        label: "No Show",
        cls: "bg-gray-100 text-gray-700",
    },
};
