import { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { loginStart, loginSuccess, loginFailure } from "../../features/auth/authSlice";
import { signInWithGoogleToPortal } from "../../utils/auth";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

// Google Identity Services script, loaded once and shared by every button.
let gisPromise = null;
function loadGoogleIdentity() {
    gisPromise ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.onload = () => resolve(window.google);
        script.onerror = () => { gisPromise = null; reject(new Error("Could not load Google sign-in")); };
        document.head.appendChild(script);
    });
    return gisPromise;
}

// "Continue with Google" for the doctor/admin portals. Signs in an existing account only.
// Google returns an ID token, which the backend verifies before issuing our own session.
export default function GoogleSignInButton({ role, redirectTo }) {
    const dispatch  = useDispatch();
    const navigate  = useNavigate();
    const container = useRef(null);
    const target    = useRef({ role, redirectTo });
    const [unavailable, setUnavailable] = useState(!CLIENT_ID);

    useEffect(() => {
        target.current = { role, redirectTo };
    }, [role, redirectTo]);

    useEffect(() => {
        if (!CLIENT_ID) return;
        let cancelled = false;

        async function handleCredential({ credential }) {
            const { role: portalRole, redirectTo: next } = target.current;
            dispatch(loginStart());
            try {
                const session = await signInWithGoogleToPortal(credential, portalRole);
                dispatch(loginSuccess(session));
                navigate(next);
            } catch (err) {
                dispatch(loginFailure(err.message));
            }
        }

        loadGoogleIdentity()
            .then((google) => {
                if (cancelled || !container.current) return;
                google.accounts.id.initialize({ client_id: CLIENT_ID, callback: handleCredential });
                google.accounts.id.renderButton(container.current, {
                    theme: "outline",
                    size:  "large",
                    text:  "continue_with",
                    shape: "rectangular",
                    width: Math.min(400, container.current.offsetWidth || 320),
                });
            })
            .catch(() => !cancelled && setUnavailable(true));

        return () => { cancelled = true; };
    }, [dispatch, navigate]);

    if (unavailable) return null;

    return (
        <>
            <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-xs uppercase tracking-wide text-gray-400">or</span>
                <div className="flex-1 h-px bg-gray-200" />
            </div>

            <div ref={container} className="w-full flex justify-center min-h-[44px]" />
        </>
    );
}
