// The AI interview: starting, answering by text and by buttons, the emergency
// banner, finishing, and an interview the server has already ended.
import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const ReactLib = require('react');
  return {
    useRouter: () => ({ push: mockPush, navigate: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void) => ReactLib.useEffect(cb, []),
    useLocalSearchParams: () => ({}),
  };
});
jest.mock('@/utils/storage', () => ({
  getAuthToken: jest.fn().mockResolvedValue('tok'),
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: jest.fn().mockResolvedValue({ granted: false }),
  setAudioModeAsync: jest.fn(),
  useAudioRecorder: () => ({ prepareToRecordAsync: jest.fn(), record: jest.fn(), stop: jest.fn(), uri: null }),
}));
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: jest.fn() }));

import InterviewScreen from '../app/(patient)/(tabs)/interview';
import * as mockStorage from '@/utils/storage';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

// turnReplies: the AI's answer to each patient turn, in order
function mockApi(turnReplies: { status?: number; body: unknown }[]) {
  const queue = [...turnReplies];
  const fetchMock = jest.fn((url: string, init?: { method?: string }) => {
    if (url.endsWith('/api/sessions') && init?.method === 'POST') return json(201, { _id: 'sess-1', status: 'in_progress' });
    if (url.endsWith('/api/sessions/sess-1/turn')) {
      const next = queue.shift()!;
      return json(next.status ?? 200, next.body);
    }
    return json(404, { error: 'not mocked' });
  });
  (globalThis as any).fetch = fetchMock;
  return fetchMock;
}

const turnBodies = (fetchMock: jest.Mock) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/turn')).map(([, init]) => JSON.parse(init.body));

async function start(screen: Awaited<ReturnType<typeof render>>) {
  await fireEvent.press(await screen.findByText('Start consultation'));
  await screen.findByText(/What's been bothering you lately\?/);
}

beforeEach(() => jest.clearAllMocks());

test('start, answer in words, then by tapping a yes/no button', async () => {
  const fetchMock = mockApi([
    { body: { status: 'continue', message: 'Have you had this pain before?', questionType: 'yes_no', options: [] } },
    { body: { status: 'continue', message: 'How severe is it from 1 to 10?', questionType: 'scale', options: [] } },
  ]);
  const screen = await render(<InterviewScreen />);
  await start(screen);
  expect(mockStorage.setItemAsync).toHaveBeenCalledWith('current_session_id', 'sess-1');

  await fireEvent.changeText(screen.getByLabelText('Your answer'), 'I have chest pain');
  await fireEvent.press(screen.getByLabelText('Send answer'));
  expect(await screen.findByText('Have you had this pain before?')).toBeTruthy();

  await fireEvent.press(screen.getByText('No'));
  expect(await screen.findByText('How severe is it from 1 to 10?')).toBeTruthy();
  expect(turnBodies(fetchMock)).toEqual([{ patient_text: 'I have chest pain' }, { patient_text: 'No' }]);
});

test('a danger warning in the AI reply becomes a separate emergency banner', async () => {
  mockApi([{ body: {
    status: 'continue',
    message: 'If the pain is crushing or spreading to your arm, call 1122 now. Does the pain spread anywhere?',
    questionType: 'text', options: [],
  } }]);
  const screen = await render(<InterviewScreen />);
  await start(screen);
  await fireEvent.changeText(screen.getByLabelText('Your answer'), 'Crushing chest pain');
  await fireEvent.press(screen.getByLabelText('Send answer'));

  expect(await screen.findByText('If the pain is crushing or spreading to your arm, call 1122 now.')).toBeTruthy();
  expect(screen.getByText('Does the pain spread anywhere?')).toBeTruthy();
});

test('when the interview is complete the patient goes to the transcript', async () => {
  mockApi([{ body: { status: 'complete', message: 'Thank you.', questionType: 'text', options: [] } }]);
  const screen = await render(<InterviewScreen />);
  await start(screen);
  await fireEvent.changeText(screen.getByLabelText('Your answer'), 'That is all');
  await fireEvent.press(screen.getByLabelText('Send answer'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/transcript', params: { session_id: 'sess-1' } }));
  expect(mockStorage.deleteItemAsync).toHaveBeenCalledWith('current_session_id');
});

test('an interview the server has ended returns to the start and explains why', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockApi([{ status: 410, body: { error: 'Session expired — no activity for over 48 hours. Please start a new session.' } }]);
  const screen = await render(<InterviewScreen />);
  await start(screen);
  await fireEvent.changeText(screen.getByLabelText('Your answer'), 'hello');
  await fireEvent.press(screen.getByLabelText('Send answer'));

  await waitFor(() => expect(alert).toHaveBeenCalledWith(
    'Interview ended', 'Session expired — no activity for over 48 hours. Please start a new session.', expect.any(Array)));
  expect(await screen.findByText('Start consultation')).toBeTruthy();
  expect(mockStorage.deleteItemAsync).toHaveBeenCalledWith('current_session_id');
  alert.mockRestore();
});

test('an empty answer is not sent', async () => {
  const fetchMock = mockApi([]);
  const screen = await render(<InterviewScreen />);
  await start(screen);
  // Whitespace-only input: the send button is replaced by the mic button,
  // so there is nothing to press — the UI itself prevents the empty send.
  await fireEvent.changeText(screen.getByLabelText('Your answer'), '   ');
  expect(screen.queryByLabelText('Send answer')).toBeNull();
  expect(turnBodies(fetchMock)).toEqual([]);
});
