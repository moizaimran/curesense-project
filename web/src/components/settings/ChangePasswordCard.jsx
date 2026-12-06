import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { selectToken, selectUser, tokenRefreshed } from "../../features/auth/authSlice";
import toast from "react-hot-toast";
import { KeyRound, Eye, EyeOff } from "lucide-react";
import { passwordProblem } from "../../utils/passwordRules";
import { api } from "../../utils/api";

const inputCls = "w-full border border-gray-300 rounded-xl px-4 py-3 pr-11 focus:outline-none focus:ring-2 focus:ring-[#264296]";

function PasswordField({ id, label, value, onChange, autoComplete }) {
    const [show, setShow] = useState(false);
    return (
        <div>
            <label htmlFor={id} className="block text-sm font-medium text-gray-600 mb-2">{label}</label>
            <div className="relative">
                <input id={id} type={show ? "text" : "password"} value={value} onChange={onChange}
                    autoComplete={autoComplete} className={inputCls} />
                <button type="button" onClick={() => setShow((s) => !s)}
                    aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
            </div>
        </div>
    );
}

// Change password for email/password accounts. The server signs out every other
// device and returns a new session for this one. Google-only accounts have no password.
export default function ChangePasswordCard() {
    const [current, setCurrent] = useState("");
    const [next,    setNext]    = useState("");
    const [confirm, setConfirm] = useState("");
    const [saving,  setSaving]  = useState(false);
    const [error,   setError]   = useState("");
    const dispatch   = useDispatch();
    const token      = useSelector(selectToken);
    const portalUser = useSelector(selectUser);
    const hasPassword = portalUser?.has_password !== false;

    async function submit(e) {
        e.preventDefault();
        setError("");
        if (!current) return setError("Enter your current password.");
        const problem = passwordProblem(next);
        if (problem) return setError(problem);
        if (next !== confirm) return setError("The new passwords don't match.");
        if (next === current) return setError("Choose a password different from your current one.");

        setSaving(true);
        try {
            const session = await api.post("/api/auth/me/password", { current_password: current, new_password: next }, token);
            dispatch(tokenRefreshed(session.access_token));
            setCurrent(""); setNext(""); setConfirm("");
            toast.success("Password changed. Other devices have been signed out.");
        } catch (err) {
            setError(err.status ? err.message : "Network error — check your connection and try again.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                <KeyRound size={24} className="text-blue-600" /> Change Password
            </h2>

            {!hasPassword ? (
                <p className="text-gray-500 mt-3">
                    You sign in with Google, so there's no CureSense password to change. Manage your password in your Google account.
                </p>
            ) : (
                <form onSubmit={submit} className="mt-6">
                    <div className="grid md:grid-cols-3 gap-6">
                        <PasswordField id="pw-current" label="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
                        <PasswordField id="pw-new" label="New password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
                        <PasswordField id="pw-confirm" label="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
                    </div>
                    <p className="text-xs text-gray-400 mt-2">At least 8 characters, including a letter and a number.</p>
                    {error && <p className="text-sm text-red-600 mt-3" role="alert">{error}</p>}
                    <button type="submit" disabled={saving}
                        className="mt-6 bg-[#264296] hover:bg-blue-900 disabled:opacity-50 text-white px-8 py-3 rounded-xl font-semibold">
                        {saving ? "Updating…" : "Update Password"}
                    </button>
                </form>
            )}
        </div>
    );
}
