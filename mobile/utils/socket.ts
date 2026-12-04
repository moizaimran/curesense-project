// One shared Socket.io connection for live messaging.
// Authenticates with the current access token; getAuthToken() refreshes it when
// it's about to expire, so every (re)connect presents a valid one. The server
// disconnects a socket when its token expires and we simply reconnect.
import { io, Socket } from "socket.io-client";

import { API_URL } from "@/constants/api";
import * as Storage from "@/utils/storage";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (socket) return socket;
  socket = io(API_URL, {
    autoConnect: false,
    transports: ["websocket"],
    auth: (cb) => {
      Storage.getAuthToken().then((token) => cb({ token })).catch(() => cb({ token: null }));
    },
  });
  // Token expired server-side: reconnect (auth() fetches a fresh token)
  socket.on("disconnect", (reason) => {
    if (reason === "io server disconnect") socket?.connect();
  });
  return socket;
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

// Join a conversation room; re-joins after every reconnect. Returns a leave function.
export function joinConversation(appointmentId: string): () => void {
  const s = connectSocket();
  const join = () => s.emit("conversation:join", { appointmentId });
  if (s.connected) join();
  s.on("connect", join);
  return () => {
    s.off("connect", join);
    s.emit("conversation:leave", { appointmentId });
  };
}
