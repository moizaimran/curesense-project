// =============================================================================
// web/src/features/auth/authSlice.js
// Stores the signed-in user and their access token.
// The token lives in memory only (never localStorage, so an injected script
// can't lift it from storage). On page load main.jsx restores it from the
// httpOnly refresh cookie; the user is kept in localStorage only for display.
// =============================================================================
import { createSlice } from "@reduxjs/toolkit";

const USER_KEY = "cs_user";

function loadUser() {
  try {
    localStorage.removeItem("cs_token"); // left over from the Firebase version
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

const initialState = {
  token:   null,
  user:    loadUser(),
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
        localStorage.setItem(USER_KEY, JSON.stringify(action.payload.user));
      } catch { /* storage unavailable — keep the in-memory session */ }
    },
    tokenRefreshed: (state, action) => {
      if (!state.user) return;
      state.token = action.payload;
    },
    loginFailure: (state, action) => {
      state.loading = false;
      state.error   = action.payload;
    },
    logout: (state) => {
      state.token = null;
      state.user  = null;
      try {
        localStorage.removeItem(USER_KEY);
      } catch { /* storage unavailable */ }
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
