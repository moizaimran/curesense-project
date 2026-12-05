// A "Back" link that always leads somewhere sensible. With `history`, it goes
// to the previous page when there is one inside the app, and to `to` when the
// page was opened directly (a bookmark, a refresh, a notification link).
import { ArrowLeft } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";

export default function BackLink({ to, label, fallbackLabel, history = false, className = "" }) {
    const navigate = useNavigate();
    const location = useLocation();

    // React Router gives the first page of a visit the key "default"
    const canGoBack = history && location.key !== "default";

    const classes = `inline-flex items-center gap-2 text-sm font-medium hover:underline ${className || "text-blue-600"}`;

    if (canGoBack) {
        return (
            <button type="button" onClick={() => navigate(-1)} className={classes}>
                <ArrowLeft size={16} aria-hidden="true" />
                {label}
            </button>
        );
    }

    return (
        <Link to={to} className={classes}>
            <ArrowLeft size={16} aria-hidden="true" />
            {fallbackLabel || label}
        </Link>
    );
}
