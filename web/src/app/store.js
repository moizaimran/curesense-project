import { configureStore } from "@reduxjs/toolkit";
import notificationReducer from "../features/notifications/notificationSlice";
import authReducer         from "../features/auth/authSlice";

export const store = configureStore({
    reducer: {
        auth:          authReducer,
        notifications: notificationReducer,
    },
});