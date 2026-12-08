// Paying for a consultation by card (sandbox gateway): validation, what is sent
// to the server, the success screen, and appointments that can't be paid.
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ appointment_id: 'appt-1' }),
}));
jest.mock('@/utils/storage', () => ({ getAuthToken: jest.fn().mockResolvedValue('tok') }));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import PaymentScreen from '../app/(patient)/payment';

const UNPAID = { required: true, amount: 2500, status: 'unpaid', method: null, due_by: new Date(Date.now() + 20 * 60000).toISOString() };
const ACCOUNTS = { currency: 'PKR', payment_window_minutes: 30, card: { sandbox: true } };

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

type Reply = { status: number; body: unknown };
const PAID: Reply = { status: 200, body: { payment: { ...UNPAID, status: 'paid', card_brand: 'Visa', card_last4: '4242' } } };

function mockApi({ payment = UNPAID as Record<string, unknown>, payReply = PAID }: { payment?: Record<string, unknown>; payReply?: Reply } = {}) {
  const fetchMock = jest.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.endsWith('/api/payments/accounts')) return json(200, ACCOUNTS);
    if (url.endsWith('/api/appointments/appt-1') && !init?.method) return json(200, { _id: 'appt-1', payment });
    if (url.endsWith('/api/appointments/appt-1/payment/card')) return json(payReply.status, payReply.body);
    return json(404, { error: 'not mocked' });
  });
  (globalThis as any).fetch = fetchMock;
  return fetchMock;
}

async function fillCard(screen: ReturnType<typeof render> extends Promise<infer R> ? R : never, card = '4242 4242 4242 4242', expiry = '1230', cvc = '123', name = 'Jane Patient') {
  await fireEvent.changeText(screen.getByLabelText('Card number'), card);
  await fireEvent.changeText(screen.getByLabelText('Expiry (MM/YY)'), expiry);
  await fireEvent.changeText(screen.getByLabelText('CVC'), cvc);
  await fireEvent.changeText(screen.getByLabelText('Name on card'), name);
}

beforeEach(() => jest.clearAllMocks());

test('a valid card is sent to the server and the success screen shows', async () => {
  const fetchMock = mockApi();
  const screen = await render(<PaymentScreen />);
  await screen.findByLabelText('Card number');
  await fillCard(screen);
  await fireEvent.press(screen.getByText(/^Pay Rs/));

  await screen.findByText('Payment successful');
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/payment/card'))!;
  expect(JSON.parse(call[1]!.body as string)).toEqual({
    card_number: '4242424242424242', exp_month: 12, exp_year: 30, cvc: '123', name_on_card: 'Jane Patient',
  });
  expect(screen.getByText(/paid with Visa ending 4242/)).toBeTruthy();

  await fireEvent.press(screen.getByText('View appointment'));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(patient)/appointment-detail', params: { appointment_id: 'appt-1', from_payment: '1' } });
});

test.each([
  ['an invalid card number', '4242 4242 4242 4241', '1230', '123', 'Jane', 'Please check the card number.'],
  ['a bad expiry month', '4242 4242 4242 4242', '1330', '123', 'Jane', 'Enter the expiry as MM/YY.'],
  ['a short CVC', '4242 4242 4242 4242', '1230', '12', 'Jane', 'CVC must be 3 or 4 digits.'],
  ['no name on the card', '4242 4242 4242 4242', '1230', '123', '  ', 'Enter the name on the card.'],
])('%s is caught before anything is sent', async (_, card, expiry, cvc, name, message) => {
  const fetchMock = mockApi();
  const screen = await render(<PaymentScreen />);
  await screen.findByLabelText('Card number');
  await fillCard(screen, card, expiry, cvc, name);
  await fireEvent.press(screen.getByText(/^Pay Rs/));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/payment/card'))).toBe(false);
});

test('a declined card shows the server message and lets the patient try again', async () => {
  mockApi({ payReply: { status: 402, body: { error: 'Your card was declined.' } } });
  const screen = await render(<PaymentScreen />);
  await screen.findByLabelText('Card number');
  await fillCard(screen, '4000 0000 0000 0002');
  await fireEvent.press(screen.getByText(/^Pay Rs/));
  expect(await screen.findByText('Your card was declined.')).toBeTruthy();
  expect(screen.getByLabelText('Card number')).toBeTruthy();
});

test('an appointment that is already paid cannot be paid again', async () => {
  mockApi({ payment: { ...UNPAID, status: 'paid' } });
  const screen = await render(<PaymentScreen />);
  expect(await screen.findByText('This appointment has already been paid.')).toBeTruthy();
  expect(screen.queryByLabelText('Card number')).toBeNull();
});

test('tapping a sandbox test card fills the form', async () => {
  mockApi();
  const screen = await render(<PaymentScreen />);
  await fireEvent.press(await screen.findByLabelText('Use test card 4242 4242 4242 4242, Visa · succeeds'));
  await waitFor(() => expect(screen.getByLabelText('Card number').props.value).toBe('4242 4242 4242 4242'));
  expect(screen.getByLabelText('Expiry (MM/YY)').props.value).toBe('12/30');
});
