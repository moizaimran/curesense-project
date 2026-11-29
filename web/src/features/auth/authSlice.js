// =============================================================================
// web/src/features/auth/authSlice.js
// Stores the signed-in user and their Firebase ID token.
// Both are persisted in localStorage so they survive a page refresh; the token is
// replaced via tokenRefreshed whenever the Firebase SDK refreshes it (hourly).
// =============================================================================
import { createSlice } from "@reduxjs/toolkit";

const TOKEN_KEY = "cs_token";
const USER_KEY  = "cs_user";

function loadFromStorage() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const user  = JSON.parse(localStorage.getItem(USER_KEY) || "null");
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

const { token: savedToken, user: savedUser } = loadFromStorage();

const initialState = {
  token:   savedToken || null,
  user:    savedUser  || null,
  loading: false,
  error:   null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    loginStart: (state) => {
      state.loading = true;
      state.error   = null;
    },
    loginSuccess: (state, action) => {
      state.loading = false;
      state.token   = action.payload.token;
      state.user    = action.payload.user;
      try {
        localStorage.setItem(TOKEN_KEY, action.payload.token);
        localStorage.setItem(USER_KEY, JSON.stringify(action.payload.user));
      } catch {}
    },
    tokenRefreshed: (state, action) => {
      if (!state.user) return;
      state.token = action.payload;
      try {
        localStorage.setItem(TOKEN_KEY, action.payload);
      } catch {}
    },
    loginFailure: (state, action) => {
      state.loading = false;
      state.error   = action.payload;
    },
    logout: (state) => {
      state.token = null;
      state.user  = null;
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      } catch {}
    },
    clearError: (state) => {
      state.error = null;
    },
    // Merge profile changes (e.g. a new photo) into the signed-in user
    userUpdated: (state, action) => {
      if (!state.user) return;
      const { doctor_profile, ...rest } = action.payload || {};
      state.user = {
        ...state.user,
        ...rest,
        ...(doctor_profile ? { doctor_profile: { ...(state.user.doctor_profile || {}), ...doctor_profile } } : {}),
      };
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(state.user));
      } catch { /* storage unavailable — keep the in-memory update */ }
    },
  },
});

export const { loginStart, loginSuccess, tokenRefreshed, loginFailure, logout, clearError, userUpdated } = authSlice.actions;

// Selectors
export const selectToken    = (state) => state.auth.token;
export const selectUser     = (state) => state.auth.user;
export const selectAuthLoading = (state) => state.auth.loading;
export const selectAuthError   = (state) => state.auth.error;

export default authSlice.reducer;
