import { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import AuthLayout from "../../components/auth/AuthLayout";
import InputField from "../../components/auth/InputField";
import PasswordInput from "../../components/auth/PasswordInput";
import {
    loginStart,
    loginSuccess,
    loginFailure,
    clearError,
    selectAuthLoading,
    selectAuthError,
    selectToken,
    selectUser,
} from "../../features/auth/authSlice";
import { signInToPortal } from "../../utils/auth";
import { api } from "../../utils/api";

const Login = () => {
    const navigate  = useNavigate();
    const dispatch  = useDispatch();
    const location  = useLocation();
    const loading   = useSelector(selectAuthLoading);
    const authError = useSelector(selectAuthError);
    const token     = useSelector(selectToken);
    const user      = useSelector(selectUser);

    // Already signed in — skip the login form entirely
    useEffect(() => {
        if (!token || !user) return;
        navigate(user.role === "admin" ? "/admin" : "/", { replace: true });
    }, [token, user, navigate]);

    const [role,     setRole]    = useState("doctor");
    const [email,    setEmail]   = useState("");
    const [password, setPassword] = useState("");

    const [showRegistered, setShowRegistered] = useState(!!location.state?.registered);
    const [showVerified,   setShowVerified]   = useState(
        new URLSearchParams(location.search).get("verified") === "true"
    );

    useEffect(() => {
        if (!showRegistered) return;
        const t = setTimeout(() => setShowRegistered(false), 8000);
        return () => clearTimeout(t);
    }, [showRegistered]);

    useEffect(() => {
        if (!showVerified) return;
        const t = setTimeout(() => setShowVerified(false), 8000);
        return () => clearTimeout(t);
    }, [showVerified]);

    // Auto-dismiss auth errors after 5 seconds
    useEffect(() => {
        if (!authError) return;
        const t = setTimeout(() => dispatch(clearError()), 5000);
        return () => clearTimeout(t);
    }, [authError, dispatch]);

    const switchRole = (next) => {
        if (next === role) return;
        setRole(next);
        setEmail("");
        setPassword("");
        dispatch(loginFailure(null));
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        dispatch(loginStart());

        try {
            const session = await signInToPortal(email, password, role);
            dispatch(loginSuccess(session));
            navigate(role === "admin" ? "/admin" : "/");
        } catch (err) {
            if (role === "doctor" && err.code === "EMAIL_NOT_VERIFIED") {
                dispatch(loginFailure(null));
                api.post("/api/doctors/resend-verification", { email }).catch(() => {});
                navigate("/doctor/verify-email", { state: { email } });
                return;
            }
            dispatch(loginFailure(err.message));
        }
    };

    return (
        <AuthLayout>
            <div className="w-full max-w-[400px] mx-auto">
                {/* Role toggle */}
                <div className="flex bg-gray-100 rounded-xl p-1 mb-8">
                    <button
                        type="button"
                        onClick={() => switchRole("doctor")}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${
                            role === "doctor"
                                ? "bg-white text-blue-600 shadow"
                                : "text-gray-500 hover:text-gray-700"
                        }`}
                    >
                        Doctor
                    </button>
                    <button
                        type="button"
                        onClick={() => switchRole("admin")}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${
                            role === "admin"
                                ? "bg-white text-blue-600 shadow"
                                : "text-gray-500 hover:text-gray-700"
                        }`}
                    >
                        Admin
                    </button>
                </div>

                <div className="text-center mb-8">
                    <h2 className="text-3xl font-bold text-gray-800">
                        Welcome back
                    </h2>
                    <p className="text-gray-500 mt-2">
                        {role === "admin"
                            ? "Sign in to the CureSense admin dashboard"
                            : "Sign in to your CureSense doctor dashboard"}
                    </p>
                </div>

                {/* Doctor-only banners */}
                {role === "doctor" && showRegistered && (
                    <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-xl text-green-700 text-sm flex justify-between items-start gap-2">
                        <span>
                            Account created! A verification link has been sent to your email — please check
                            your inbox (and spam folder) and click it to verify your address. Your profile
                            is also pending admin verification; you&apos;ll be able to log in once approved.
                        </span>
                        <button
                            onClick={() => setShowRegistered(false)}
                            className="text-green-500 hover:text-green-700 font-bold shrink-0 leading-none"
                        >×</button>
                    </div>
                )}

                {role === "doctor" && showVerified && (
                    <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-700 text-sm flex justify-between items-start gap-2">
                        <span>Email verified successfully! You can sign in once an admin approves your account.</span>
                        <button
                            onClick={() => setShowVerified(false)}
                            className="text-blue-500 hover:text-blue-700 font-bold shrink-0 leading-none"
                        >×</button>
                    </div>
                )}

                {authError && (
                    <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
                        {authError}
                    </div>
                )}

                <form onSubmit={handleLogin}>
                    <InputField
                        label="Email Address"
                        type="email"
                        placeholder={role === "admin" ? "admin@curesense.com" : "doctor@example.com"}
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); if (authError) dispatch(clearError()); }}
                    />

                    <PasswordInput value={password} onChange={(e) => { setPassword(e.target.value); if (authError) dispatch(clearError()); }} />

                    <div className="flex justify-between items-center mb-6">
                        <label className="flex items-center gap-2 text-sm text-gray-600">
                            <input type="checkbox" className="w-4 h-4 accent-blue-600" />
                            Remember me
                        </label>
                        <Link
                            to={role === "admin" ? "/admin/forgot-password" : "/doctor/forgot-password"}
                            className="text-sm text-blue-600 hover:underline"
                        >
                            Forgot Password?
                        </Link>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-blue-600 text-white py-3 rounded-xl font-semibold hover:bg-blue-700 transition shadow-md disabled:opacity-60"
                    >
                        {loading ? "Signing in…" : "Sign in"}
                    </button>
                </form>


                {role === "doctor" && (
                    <p className="text-center text-sm text-gray-600 mt-6">
                        Don&apos;t have an account?
                        <Link to="/doctor/signup" className="text-blue-600 font-semibold ml-1 hover:underline">
                            Create an account
                        </Link>
                    </p>
                )}
            </div>
        </AuthLayout>
    );
};

export default Login;
