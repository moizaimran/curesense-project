// Mock external storage backends before importing the module under test
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem:    jest.fn().mockResolvedValue(null),
  setItem:    jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync:    jest.fn().mockResolvedValue(null),
  setItemAsync:    jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

// Loading the real module pulls in native Expo modules (and replaces global fetch)
const mockUnregisterPush = jest.fn(async (_access: string | null) => {});
jest.mock('../utils/pushNotifications', () => ({ unregisterPushNotifications: mockUnregisterPush }));

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { getItemAsync, setItemAsync, deleteItemAsync } from '../utils/storage';

// jest-expo defaults to ios; Platform.OS = 'ios' exercises the SecureStore path.
describe('storage — native platform (ios)', () => {
  beforeEach(() => jest.clearAllMocks());

  test('getItemAsync delegates to SecureStore', async () => {
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('token-abc');
    const result = await getItemAsync('auth_token');
    expect(SecureStore.getItemAsync).toHaveBeenCalledWith('auth_token');
    expect(result).toBe('token-abc');
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
  });

  test('setItemAsync delegates to SecureStore', async () => {
    await setItemAsync('auth_token', 'jwt.value');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('auth_token', 'jwt.value');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  test('deleteItemAsync delegates to SecureStore', async () => {
    await deleteItemAsync('auth_token');
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('auth_token');
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
  });

  test('getItemAsync returns null when key does not exist', async () => {
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
    const result = await getItemAsync('missing_key');
    expect(result).toBeNull();
  });
});

// Override Platform.OS to simulate the web path.
describe('storage — web platform', () => {
  const originalOS = Platform.OS;

  beforeAll(() => {
    (Platform as any).OS = 'web';
  });

  afterAll(() => {
    (Platform as any).OS = originalOS;
  });

  beforeEach(() => jest.clearAllMocks());

  test('getItemAsync delegates to AsyncStorage', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('web-token');
    const result = await getItemAsync('auth_token');
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('auth_token');
    expect(result).toBe('web-token');
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
  });

  test('setItemAsync delegates to AsyncStorage', async () => {
    await setItemAsync('auth_token', 'jwt.web');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('auth_token', 'jwt.web');
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });

  test('deleteItemAsync delegates to AsyncStorage.removeItem', async () => {
    await deleteItemAsync('auth_token');
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('auth_token');
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  test('getItemAsync returns null when key absent from AsyncStorage', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(null);
    const result = await getItemAsync('no_key');
    expect(result).toBeNull();
  });
});

// ── Session: access token in memory, refresh token in SecureStore ────────────
describe('session tokens', () => {
  type StorageModule = typeof import('../utils/storage');
  let storage: StorageModule;
  let secure: Record<string, string>;
  const fetchMock = jest.fn();

  const json = (status: number, body: object) => ({ ok: status < 400, status, json: async () => body });
  const session = (n: number) => ({ access_token: `access-${n}`, expires_in: 900, refresh_token: `refresh-${n}` });

  beforeEach(() => {
    jest.resetModules();
    secure = {};
    const SS = require('expo-secure-store');
    SS.getItemAsync.mockImplementation(async (k: string) => secure[k] ?? null);
    SS.setItemAsync.mockImplementation(async (k: string, v: string) => { secure[k] = v; });
    SS.deleteItemAsync.mockImplementation(async (k: string) => { delete secure[k]; });
    fetchMock.mockReset();
    (globalThis as any).fetch = fetchMock;
    storage = require('../utils/storage');
  });

  test('nobody signed in → null, no network call', async () => {
    expect(await storage.getAuthToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('saved session is used from memory until it nears expiry', async () => {
    await storage.saveSession(session(1));
    expect(secure.refresh_token).toBe('refresh-1');
    expect(await storage.getAuthToken()).toBe('access-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('after an app restart the stored refresh token is exchanged and rotated', async () => {
    secure.refresh_token = 'refresh-1';
    fetchMock.mockResolvedValueOnce(json(200, session(2)));

    expect(await storage.getAuthToken()).toBe('access-2');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/auth\/refresh$/), expect.objectContaining({
      method: 'POST', body: JSON.stringify({ refresh_token: 'refresh-1' }),
    }));
    expect(secure.refresh_token).toBe('refresh-2');
  });

  test('expired access token triggers a refresh', async () => {
    await storage.saveSession({ ...session(1), expires_in: 30 }); // inside the 60 s early window
    fetchMock.mockResolvedValueOnce(json(200, session(2)));
    expect(await storage.getAuthToken()).toBe('access-2');
  });

  test('concurrent calls share one refresh (the token rotates on every use)', async () => {
    secure.refresh_token = 'refresh-1';
    fetchMock.mockResolvedValueOnce(json(200, session(2)));
    const tokens = await Promise.all([storage.getAuthToken(), storage.getAuthToken(), storage.getAuthToken()]);
    expect(tokens).toEqual(['access-2', 'access-2', 'access-2']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('revoked session (401) signs the device out', async () => {
    secure.refresh_token = 'refresh-1';
    fetchMock.mockResolvedValueOnce(json(401, { error: 'expired' }));
    expect(await storage.getAuthToken()).toBeNull();
    expect(secure.refresh_token).toBeUndefined();
  });

  test('offline / server error keeps the refresh token for next time', async () => {
    secure.refresh_token = 'refresh-1';
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await storage.getAuthToken()).toBeNull();
    fetchMock.mockResolvedValueOnce(json(500, {}));
    expect(await storage.getAuthToken()).toBeNull();
    expect(secure.refresh_token).toBe('refresh-1');
  });

  test('signOut revokes the session on the server and clears local state', async () => {
    await storage.saveSession(session(1));
    secure.role = 'patient';
    secure.patient_id = 'p1';
    fetchMock.mockResolvedValueOnce(json(200, {}));

    await storage.signOut();

    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/auth\/logout$/), expect.objectContaining({
      body: JSON.stringify({ refresh_token: 'refresh-1' }),
    }));
    expect(secure).toEqual({});
    expect(await storage.getAuthToken()).toBeNull();
    // This phone's push token is removed while the access token is still valid
    expect(mockUnregisterPush).toHaveBeenCalledWith('access-1');
  });

  test('signOut still completes if removing the push token fails', async () => {
    await storage.saveSession(session(1));
    mockUnregisterPush.mockRejectedValueOnce(new Error('offline'));
    fetchMock.mockResolvedValueOnce(json(200, {}));

    await storage.signOut();

    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/auth\/logout$/), expect.anything());
    expect(secure).toEqual({});
  });
});
