import { Stack, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import * as Storage from '@/utils/storage';
import { initPushNotifications } from '@/utils/pushNotifications';
import { connectSocket } from '@/utils/socket';
import { refreshUnreadReplies } from '@/utils/unreadReplies';

// Mounted only while a patient is signed in, so this is where push
// notifications are registered and notification taps are handled.
export default function PatientLayout() {
  const router = useRouter();

  // Guard: if no refresh token is stored the user is not signed in at all.
  // Redirect to login immediately, before any patient screen is painted.
  // This handles cold-start + navigation-state restoration without a flicker.
  useEffect(() => {
    void Storage.getItemAsync("refresh_token").then((rt) => {
      if (!rt) router.replace("/" as any);
    });
  }, []);

  // Guard: profile must be complete before the patient can use the app.
  useEffect(() => {
    void Storage.getItemAsync("profile_complete").then((v) => {
      if (v === "false") router.replace("/(auth)/complete-profile" as any);
    });
  }, []);

  useEffect(() => {
    const stopPush = initPushNotifications((route) => router.push(route as any));

    // Keep the unread-reply badge current: now, on every doctor reply, and when the app returns
    void refreshUnreadReplies();
    const socket = connectSocket();
    const onActivity = (p: any) => { if (p?.from === 'doctor') void refreshUnreadReplies(); };
    socket.on('conversation:activity', onActivity);
    const appSub = AppState.addEventListener('change', (s) => { if (s === 'active') void refreshUnreadReplies(); });

    return () => {
      stopPush();
      socket.off('conversation:activity', onActivity);
      appSub.remove();
    };
  }, [router]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="transcript" />
      <Stack.Screen name="report-sheet" />
      <Stack.Screen name="body-map" />
    </Stack>
  );
}
