// Small display pieces of the doctor's case page (pages/CaseDiagnosis.jsx).

// ─────────────────────────────────────────────────────────────────────────────
// Section wrapper
// ─────────────────────────────────────────────────────────────────────────────

// One part of the clinical report: label on the left, content on the right
export function ReportRow({ id, title, children }) {
    return (
        <section
            id={id}
            aria-labelledby={`${id}-title`}
            className="grid md:grid-cols-[11rem_minmax(0,1fr)] gap-x-8 gap-y-2 px-6 sm:px-8 py-6 border-t border-slate-100 first-of-type:border-t-0 scroll-mt-24"
        >
            <h3 id={`${id}-title`} className="text-sm font-semibold text-slate-500 md:pt-0.5">{title}</h3>
            <div className="min-w-0 text-[15px] leading-relaxed text-slate-700">{children}</div>
        </section>
    );
}

export function Section({ icon, title, id, children }) {
    return (
        <section
            id={id}
            aria-labelledby={id ? `${id}-title` : undefined}
            className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 scroll-mt-24"
        >

            <div className="flex items-center gap-3 mb-4">

                <div className="text-blue-600 shrink-0 [&>svg]:w-5 [&>svg]:h-5">
                    {icon}
                </div>

                <h2 id={id ? `${id}-title` : undefined} className="text-lg font-semibold text-slate-800">
                    {title}
                </h2>

            </div>

            {children}

        </section>
    );
}


// ─────────────────────────────────────────────────────────────────────────────
// Info tile
// ─────────────────────────────────────────────────────────────────────────────

export function InfoTile({ label, value }) {
    return (
        <div className="min-w-0">
            <dt className="text-[13px] text-slate-500">{label}</dt>
            <dd className="mt-0.5 font-semibold text-slate-800 break-words">{value || "—"}</dd>
        </div>
    );
}


// ─────────────────────────────────────────────────────────────────────────────
// Diagnosis badge
// ─────────────────────────────────────────────────────────────────────────────

export function PlausibilityBadge({ value }) {

    const styles = {
        likely: "bg-green-100 text-green-700",
        possible: "bg-yellow-100 text-yellow-700",
        unlikely: "bg-red-100 text-red-700",
    };

    return (
        <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                styles[value] || "bg-gray-100 text-gray-700"
            }`}
        >
            {value || "Unknown"}
        </span>
    );
}


// ─────────────────────────────────────────────────────────────────────────────
// Upload type badge
// ─────────────────────────────────────────────────────────────────────────────

export function UploadTypeBadge({ type }) {

    const labels = {
        pdf: "PDF / Report",
        xray: "X-Ray",
        ct_mri: "CT / MRI",
    };

    return (
        <span className="bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-full text-xs font-semibold">
            {labels[type] || type}
        </span>
    );
}
