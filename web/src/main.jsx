import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

import { Provider } from "react-redux";

import { store } from "./app/store";

import { RouterProvider } from "react-router-dom";
import router from "./routes/AppRouter";
import toast, { Toaster } from "react-hot-toast";
import { setSessionRefresher, setUnauthorizedHandler } from "./utils/api";
import { configureSocket, disconnectSocket } from "./utils/socket";
import { refreshPortalSession, signOutOfPortal } from "./utils/auth";
import { loginSuccess, logout, tokenRefreshed } from "./features/auth/authSlice";

// Doctor and admin portals share one origin, so they share one refresh cookie.
// If someone signed in as a different account in another tab, this tab must not
// silently pick up that account's session — sign it out instead.
function isSameAccount(sessionUser) {
    const current = store.getState().auth.user;
    return !current || String(current.id ?? current._id) === String(sessionUser.id ?? sessionUser._id);
}

async function refreshAccessToken(failedToken) {
    const current = store.getState().auth.token;
    if (current && current !== failedToken) return current; // another call already refreshed
    try {
        const session = await refreshPortalSession();
        if (!isSameAccount(session.user)) {
            store.dispatch(logout());
            toast.error("You signed in with a different account in another tab. Please sign in again.", { id: "account-switched" });
            return null;
        }
        store.dispatch(tokenRefreshed(session.access_token));
        return session.access_token;
    } catch {
        return null;
    }
}

setSessionRefresher(refreshAccessToken);
configureSocket({
    tokenGetter:    () => store.getState().auth.token,
    tokenRefresher: refreshAccessToken,
});

setUnauthorizedHandler(() => {
    void signOutOfPortal();
    disconnectSocket();
    store.dispatch(logout());
});

// The access token isn't stored across reloads; get a fresh one from the refresh cookie.
async function restoreSession() {
    if (!store.getState().auth.user) return;
    try {
        const session = await refreshPortalSession();
        if (isSameAccount(session.user)) {
            store.dispatch(loginSuccess({ token: session.access_token, user: session.user }));
            return;
        }
    } catch {
        // No valid session — fall through to sign out
    }
    store.dispatch(logout());
}

restoreSession().finally(() => {
    createRoot(document.getElementById("root")).render(

        <StrictMode>

            <Provider store={store}>

                <RouterProvider router={router} />
                <Toaster
                position="top-right"
                reverseOrder={false}
            />

            </Provider>

        </StrictMode>

    );
});
