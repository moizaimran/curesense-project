import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

import { Provider } from "react-redux";

import { store } from "./app/store";

import { RouterProvider } from "react-router-dom";
import router from "./routes/AppRouter";
import toast, { Toaster } from "react-hot-toast";
import { onIdTokenChanged } from "firebase/auth";
import { firebaseAuth } from "./config/firebase";
import { setUnauthorizedHandler } from "./utils/api";
import { signOutOfPortal } from "./utils/auth";
import { logout, tokenRefreshed } from "./features/auth/authSlice";

// Doctor and admin portals share one origin, so they share one Firebase session.
// If someone signs in as a different account in another tab, this tab must not
// silently pick up that account's token — sign it out instead.
onIdTokenChanged(firebaseAuth, async (fbUser) => {
    if (!fbUser) return;
    const current = store.getState().auth.user;
    if (current?.email && fbUser.email?.toLowerCase() !== current.email.toLowerCase()) {
        store.dispatch(logout());
        toast.error("You signed in with a different account in another tab. Please sign in again.", { id: "account-switched" });
        return;
    }
    store.dispatch(tokenRefreshed(await fbUser.getIdToken()));
});

setUnauthorizedHandler(() => {
    void signOutOfPortal();
    store.dispatch(logout());
});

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
