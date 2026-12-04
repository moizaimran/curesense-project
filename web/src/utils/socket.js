// =============================================================================
// web/src/utils/socket.js — one shared Socket.io connection for live messaging
//
// Authenticates with the current access token. The server disconnects a
// socket when its token expires; we then refresh the session (the same silent
// refresh the REST client uses) and reconnect with the new token.
// =============================================================================
import { io } from "socket.io-client";

const BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

let socket = null;
let getToken = () => null;
let refreshToken = async () => null;

// main.jsx wires these to the auth store and the session refresher
export function configureSocket({ tokenGetter, tokenRefresher }) {
    getToken = tokenGetter;
    refreshToken = tokenRefresher;
}

export function getSocket() {
    if (socket) return socket;
    socket = io(BASE, {
        autoConnect: false,
        transports: ["websocket"],
        auth: (cb) => cb({ token: getToken() }),
    });

    socket.on("connect_error", async (err) => {
        if (err?.message !== "UNAUTHORIZED") return; // network errors: socket.io retries by itself
        const fresh = await refreshToken(getToken()).catch(() => null);
        if (fresh) socket.connect();
    });

    // Server closed it (token expired): reconnect with a refreshed token
    socket.on("disconnect", async (reason) => {
        if (reason !== "io server disconnect") return;
        const fresh = await refreshToken(getToken()).catch(() => null);
        if (fresh) socket.connect();
    });
    return socket;
}

export function connectSocket() {
    const s = getSocket();
    if (!s.connected && getToken()) s.connect();
    return s;
}

export function disconnectSocket() {
    socket?.disconnect();
}

// Join a conversation room; re-joins automatically after every reconnect.
// Returns a function that leaves it.
export function joinConversation(appointmentId) {
    const s = connectSocket();
    const join = () => s.emit("conversation:join", { appointmentId });
    if (s.connected) join();
    s.on("connect", join);
    return () => {
        s.off("connect", join);
        s.emit("conversation:leave", { appointmentId });
    };
}
