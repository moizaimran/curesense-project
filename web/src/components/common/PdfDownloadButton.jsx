import { useState } from "react";
import { Download } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "../../utils/api";

// Asks the backend for a PDF (rendered once, stored privately) and starts the
// download from the short-lived signed link it returns.
export default function PdfDownloadButton({ path, token, label = "Download PDF", title, className = "", compact = false }) {
    const [busy, setBusy] = useState(false);

    async function download() {
        setBusy(true);
        try {
            const { url } = await api.get(path, token);
            const link = document.createElement("a");
            link.href = url;
            link.rel = "noopener";
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            toast.error(err.message || "Could not prepare the PDF. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <button
            type="button"
            onClick={download}
            disabled={busy}
            title={title}
            className={className || (compact
                ? "flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 disabled:opacity-60"
                : "flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 text-slate-700 text-sm font-medium transition disabled:opacity-60")}
        >
            <Download size={compact ? 13 : 16} />
            {busy ? "Preparing PDF…" : label}
        </button>
    );
}
