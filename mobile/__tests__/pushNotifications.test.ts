// The app must still start when the notification modules aren't in the build
jest.mock('expo-notifications', () => { throw new Error("Cannot find native module 'ExpoPushTokenManager'"); });
jest.mock('expo-device', () => { throw new Error("Cannot find native module 'ExpoDevice'"); });
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));

import { initPushNotifications, routeForNotification } from '../utils/pushNotifications';

test('missing native modules: importing and starting push does not crash', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const stop = initPushNotifications(jest.fn());
  expect(typeof stop).toBe('function');
  stop();
  warn.mockRestore();
});

test('a tapped message notification opens that appointment chat', () => {
  const response: any = { notification: { request: { content: { data: { type: 'message', appointment_id: 'a1' } } } } };
  expect(routeForNotification(response)).toEqual({ pathname: '/(patient)/appointment-detail', params: { appointment_id: 'a1' } });
  expect(routeForNotification(null)).toBeNull();
});

test('a tapped prescription notification opens the Details tab, where the prescription is', () => {
  const response: any = { notification: { request: { content: { data: { type: 'prescription', appointment_id: 'a2' } } } } };
  expect(routeForNotification(response)).toEqual({
    pathname: '/(patient)/appointment-detail',
    params: { appointment_id: 'a2', tab: 'details' },
  });
});
