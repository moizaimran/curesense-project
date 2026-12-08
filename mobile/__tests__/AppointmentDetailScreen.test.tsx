// The appointment screen: chatting with the doctor (send, live replies over
// Socket.io, read receipts), which tab opens, and failures.
import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

let mockParams: Record<string, string> = { appointment_id: 'appt-1' };
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn(), navigate: jest.fn() }),
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => React.useEffect(cb, []),
  };
});
jest.mock('@/utils/storage', () => ({ getAuthToken: jest.fn().mockResolvedValue('tok') }));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: jest.fn() }));
jest.mock('@/utils/chatAttachment', () => ({
  canUsePhotoPicker: () => false, choosePhoto: jest.fn(), takePhoto: jest.fn(), pickDocument: jest.fn(),
  readBase64: jest.fn(), formatSize: () => '1 KB',
}));
const mockSetActiveConversation = jest.fn();
jest.mock('@/utils/pushNotifications', () => ({ setActiveConversation: (...a: unknown[]) => mockSetActiveConversation(...a) }));
jest.mock('@/utils/unreadReplies', () => ({ refreshUnreadReplies: jest.fn() }));

// A fake live-chat connection: tests call mockSocket.emit(event, payload) like the server would
const mockHandlers: Record<string, ((p: any) => void)[]> = {};
const mockSocket = {
  on: (e: string, fn: (p: any) => void) => { (mockHandlers[e] ||= []).push(fn); },
  off: (e: string, fn: (p: any) => void) => { mockHandlers[e] = (mockHandlers[e] || []).filter((f) => f !== fn); },
  emit: (e: string, p: any) => (mockHandlers[e] || []).forEach((f) => f(p)),
};
jest.mock('@/utils/socket', () => ({ connectSocket: () => mockSocket, joinConversation: () => () => {} }));

import AppointmentDetailScreen from '../app/(patient)/appointment-detail';

const APPT = {
  _id: 'appt-1',
  status: 'confirmed',
  has_unread_patient_query: false,
  has_new_test_upload: false,
  requested_slot: { date: '2027-01-04', start_time: '09:00', end_time: '09:30' },
  doctor_id: { _id: 'dp-1', specialty: 'Cardiologist', hospital_clinic: 'PIMS', user_id: { name: 'Sara Ahmed' } },
  feedback: null,
  test_uploads: [],
  queries: [{ _id: 'q-1', sender: 'doctor', message: 'How is the chest pain today?', created_at: '2027-01-04T09:05:00Z', read: false }],
  report_id: 'rep-1',
  payment: { required: false, amount: 0, status: 'not_required', method: null },
};

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

function mockApi(appt = APPT, sendReply: { status: number; body: unknown } | null = null) {
  const fetchMock = jest.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.endsWith('/api/appointments/appt-1') && !init?.method) return json(200, appt);
    if (url.endsWith('/queries/read')) return json(200, { ok: true });
    if (url.endsWith('/api/appointments/appt-1/queries') && init?.method === 'POST') {
      if (sendReply) return json(sendReply.status, sendReply.body);
      const { message } = JSON.parse(init.body!);
      return json(201, { query: { _id: 'q-2', sender: 'patient', message, created_at: '2027-01-04T09:10:00Z', read: false } });
    }
    return json(404, { error: 'not mocked' });
  });
  (globalThis as any).fetch = fetchMock;
  return fetchMock;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { appointment_id: 'appt-1' };
  for (const k of Object.keys(mockHandlers)) delete mockHandlers[k];
});

test('an ongoing appointment opens on the chat, marks it read and stops push banners for it', async () => {
  const fetchMock = mockApi();
  const screen = await render(<AppointmentDetailScreen />);
  expect(await screen.findByText('How is the chest pain today?')).toBeTruthy();
  expect(screen.getByLabelText('Send message')).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/queries/read') && init?.method === 'PATCH')).toBe(true);
  expect(mockSetActiveConversation).toHaveBeenCalledWith('appt-1');
});

test('sending a message posts it once (with a retry-safe id) and shows it', async () => {
  const fetchMock = mockApi();
  const screen = await render(<AppointmentDetailScreen />);
  const input = await screen.findByPlaceholderText(/Message Dr\. Sara Ahmed/);
  await fireEvent.changeText(input, '  The pain is worse today.  ');
  await fireEvent.press(screen.getByLabelText('Send message'));

  expect(await screen.findByText('The pain is worse today.')).toBeTruthy();
  const posts = fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/queries') && init?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ message: 'The pain is worse today.', client_id: 'uuid-1' });
});

test("the doctor's reply arrives live and is marked read", async () => {
  const fetchMock = mockApi();
  const screen = await render(<AppointmentDetailScreen />);
  await screen.findByText('How is the chest pain today?');
  fetchMock.mockClear();

  await act(async () => {
    mockSocket.emit('message:new', {
      appointmentId: 'appt-1',
      message: { _id: 'q-9', sender: 'doctor', message: 'Please come to the clinic today.', created_at: '2027-01-04T10:00:00Z', read: false },
    });
  });
  expect(await screen.findByText('Please come to the clinic today.')).toBeTruthy();
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/queries/read') && init?.method === 'PATCH')).toBe(true));
});

test("a message for a different appointment doesn't appear here", async () => {
  mockApi();
  const screen = await render(<AppointmentDetailScreen />);
  await screen.findByText('How is the chest pain today?');
  await act(async () => {
    mockSocket.emit('message:new', {
      appointmentId: 'appt-OTHER',
      message: { _id: 'q-x', sender: 'doctor', message: 'Not for you', created_at: '2027-01-04T10:00:00Z', read: false },
    });
  });
  expect(screen.queryByText('Not for you')).toBeNull();
});

test('a send failure tells the patient and keeps the typed text', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockApi(APPT, { status: 409, body: { error: 'This appointment is closed for messages.' } });
  const screen = await render(<AppointmentDetailScreen />);
  const input = await screen.findByPlaceholderText(/Message Dr\. Sara Ahmed/);
  await fireEvent.changeText(input, 'Hello?');
  await fireEvent.press(screen.getByLabelText('Send message'));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Error', 'This appointment is closed for messages.'));
  expect(input.props.value).toBe('Hello?');
  alert.mockRestore();
});

test('opened from a prescription notification, the Details tab shows first', async () => {
  mockParams = { appointment_id: 'appt-1', tab: 'details' };
  mockApi();
  const screen = await render(<AppointmentDetailScreen />);
  expect(await screen.findByText('Cancel appointment')).toBeTruthy();
  expect(screen.queryByLabelText('Send message')).toBeNull();
});

test('a finished appointment opens on Details', async () => {
  mockApi({ ...APPT, status: 'completed' });
  const screen = await render(<AppointmentDetailScreen />);
  await screen.findAllByText(/Sara Ahmed/);
  expect(screen.queryByLabelText('Send message')).toBeNull();
});
