// Booking a consultation: choosing a day from the doctor's online days, what is
// sent to the server, where the patient goes next (free → appointment, paid →
// payment), full days, and errors.
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/utils/storage', () => ({ getAuthToken: jest.fn().mockResolvedValue('tok') }));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import BookAppointmentScreen from '../app/(patient)/book-appointment';

const DATES = [
  { date: '2099-01-05', start_time: '09:00', end_time: '13:00', max_patients: 8, spots_left: 3, full: false },
  { date: '2099-01-06', start_time: '14:00', end_time: '18:00', max_patients: null, full: false },
  { date: '2099-01-07', start_time: '09:00', end_time: '12:00', max_patients: 5, spots_left: 0, full: true },
];

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

function mockApi({ fee = 0, dates = DATES, book = { status: 201, body: { appointment: { _id: 'appt-new' }, payment_required: false } } as { status: number; body: unknown } } = {}) {
  const fetchMock = jest.fn((url: string, init?: { method?: string }) => {
    if (url.endsWith('/api/doctors/dp-1')) return json(200, { _id: 'dp-1', consultation_fee: fee });
    if (url.endsWith('/api/doctors/dp-1/availability/dates')) return json(200, { dates });
    if (url.endsWith('/api/appointments') && init?.method === 'POST') return json(book.status, book.body);
    return json(404, { error: 'not mocked' });
  });
  (globalThis as any).fetch = fetchMock;
  return fetchMock;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { doctor_profile_id: 'dp-1', doctor_name: 'Sara Ahmed', specialty: 'Cardiologist', report_id: 'rep-1', session_id: 's-1' };
});

test('a free consultation: pick a day, request it, open the new appointment', async () => {
  const fetchMock = mockApi();
  const screen = await render(<BookAppointmentScreen />);
  await fireEvent.press(await screen.findByLabelText('5 January 2099, 3 places left'));
  await fireEvent.press(await screen.findByText('Request appointment'));

  // Free booking shows a success panel first; "View appointment" triggers the navigation
  await fireEvent.press(await screen.findByText('View appointment'));

  await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  const post = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/api/appointments') && init?.method === 'POST')!;
  expect(JSON.parse((post[1] as any).body)).toEqual({
    doctor_profile_id: 'dp-1', report_id: 'rep-1', slot: { date: '2099-01-05', start_time: '09:00', end_time: '13:00' },
  });
  expect(mockReplace).toHaveBeenCalledWith({
    pathname: '/(patient)/appointment-detail', params: { appointment_id: 'appt-new', doctor_name: 'Sara Ahmed' },
  });
});

test('a paid consultation goes straight to payment', async () => {
  mockApi({ fee: 2500, book: { status: 201, body: { appointment: { _id: 'appt-paid' }, payment_required: true } } });
  const screen = await render(<BookAppointmentScreen />);
  await fireEvent.press(await screen.findByLabelText('6 January 2099'));
  await fireEvent.press(await screen.findByText(/^Continue to payment, Rs/));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
    pathname: '/(patient)/payment', params: { appointment_id: 'appt-paid', doctor_name: 'Sara Ahmed' },
  }));
});

test('a fully booked day cannot be chosen', async () => {
  mockApi();
  const screen = await render(<BookAppointmentScreen />);
  const full = await screen.findByLabelText('7 January 2099, fully booked');
  expect(full.props.accessibilityState).toMatchObject({ disabled: true });
  await fireEvent.press(full);
  expect(screen.queryByText('Request appointment')).toBeNull();
});

test('if the day fills up while booking, the patient is told and the days are reloaded', async () => {
  const fetchMock = mockApi({ book: { status: 409, body: { error: 'That day is fully booked. Please choose another day.' } } });
  const screen = await render(<BookAppointmentScreen />);
  await fireEvent.press(await screen.findByLabelText('5 January 2099, 3 places left'));
  await fireEvent.press(await screen.findByText('Request appointment'));
  expect(await screen.findByText('That day is fully booked. Please choose another day.')).toBeTruthy();
  const dateLoads = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/availability/dates'));
  expect(dateLoads.length).toBe(2);
  expect(mockReplace).not.toHaveBeenCalled();
});

test('a doctor with no online days shows a clear message', async () => {
  mockApi({ dates: [] });
  const screen = await render(<BookAppointmentScreen />);
  expect(await screen.findByText('This doctor has no available dates right now.')).toBeTruthy();
});

test('booking without a report to share is stopped before anything is sent', async () => {
  mockParams = { ...mockParams, report_id: '' };
  const fetchMock = mockApi();
  const screen = await render(<BookAppointmentScreen />);
  await fireEvent.press(await screen.findByLabelText('6 January 2099'));
  await fireEvent.press(await screen.findByText('Request appointment'));
  expect(await screen.findByText('Please select a report to share with the doctor before booking.')).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/api/appointments') && init?.method === 'POST')).toBe(false);
});
