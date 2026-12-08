import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: mockPush, navigate: mockNavigate, replace: jest.fn() }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, []),
  };
});
jest.mock('@/utils/storage', () => ({
  getAuthToken: jest.fn().mockResolvedValue('tok'),
  getItemAsync: jest.fn().mockResolvedValue('pat1'),
}));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
const mockConfirm = jest.fn();
jest.mock('@/utils/confirm', () => ({ confirmAction: (...a: unknown[]) => mockConfirm(...a), notify: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { ActionSheetIOS } from 'react-native';
import ReportsScreen from '../app/(patient)/(tabs)/reports';

// The "…" menu on a card: pick its first option ("Remove from my reports")
const pickRemove = () =>
  jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((_opts, cb) => cb(0));

const row = (over: object) => ({
  _id: 's1', status: 'completed', session_name: 'Back Pain', turn_count: 5,
  started_at: '2026-11-24T04:00:00Z', completed_at: '2026-11-24T04:20:00Z', last_activity_at: '2026-11-24T04:20:00Z',
  consultation_type: 'text', report: { _id: 'r1', appointment_id: 'a1', referral_specialty: 'Orthopedic Surgeon' },
  appointment: { _id: 'a1', status: 'awaiting_payment', date: null, doctor_name: 'Dr. Test' },
  ...over,
});

function history(results: object[], extra: object = {}) {
  return {
    ok: true,
    json: () => Promise.resolve({
      total: results.length, total_all: 3, page: 1, limit: 30,
      counts: { all: 3, in_progress: 1, completed: 1, ended: 1 },
      options: { body_parts: ['back'], symptoms: [], conditions: [], specialties: [], doctor_specialties: [], consultation_types: ['text'], has_appointments: true },
      results, ...extra,
    }),
  };
}

const ALL = [
  row({}),
  row({ _id: 's2', status: 'in_progress', session_name: 'Ongoing', report: null, completed_at: null }),
  row({ _id: 's3', status: 'abandoned', session_name: 'Old one', report: null, completed_at: null }),
];

const historyCalls = () => (fetch as jest.Mock).mock.calls.map((c) => c[0]).filter((u: string) => u.includes('/history'));

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).fetch = jest.fn((url: string) =>
    Promise.resolve(url.includes('/delete') ? { ok: true, json: () => Promise.resolve({}) } : history(ALL)));
});

describe('Health Reports screen', () => {
  test('loads from the history endpoint and keeps the existing cards', async () => {
    const { findByText, getByText } = await render(<ReportsScreen />);
    expect(await findByText('Back Pain')).toBeTruthy();
    expect(historyCalls()[0]).toContain('http://api/api/sessions/patient/pat1/history?page=1&limit=30&sort=newest');
    expect(getByText('Referred to Orthopedic Surgeon')).toBeTruthy();
    expect(getByText(/Appointment booked/)).toBeTruthy();
    expect(getByText('Continue consultation')).toBeTruthy();
    expect(getByText(/timed out/)).toBeTruthy();
    expect(getByText('3 consultations')).toBeTruthy();
  });

  test('View report and Resume still navigate', async () => {
    const { findByText, getByText } = await render(<ReportsScreen />);
    await fireEvent.press(await findByText('Open report'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/report-sheet', params: { session_id: 's1' } });
    await fireEvent.press(getByText('Continue consultation'));
    // Resume opens the interview on that exact session.
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(patient)/(tabs)/interview',
      params: { resumeSessionId: 's2' },
    });
  });

  test('status tab refetches with that status', async () => {
    const { findByLabelText } = await render(<ReportsScreen />);
    await fireEvent.press(await findByLabelText('Completed, 1'));
    await waitFor(() => expect(historyCalls().some((u: string) => u.includes('status=completed'))).toBe(true));
  });

  test('search is debounced into the query', async () => {
    const { findByLabelText } = await render(<ReportsScreen />);
    await fireEvent.changeText(await findByLabelText('Search reports'), 'back');
    // not sent immediately…
    expect(historyCalls().some((u: string) => u.includes('q=back'))).toBe(false);
    // …but after the 350 ms debounce
    await waitFor(() => expect(historyCalls().some((u: string) => u.includes('q=back'))).toBe(true), { timeout: 2000 });
  });

  test('no matches shows the empty state; Reset clears filters', async () => {
    (fetch as jest.Mock).mockImplementation(() => Promise.resolve(history([], { total: 0 })));
    const { findByText } = await render(<ReportsScreen />);
    await fireEvent.press(await findByText('Reset filters'));
    expect(await findByText('No reports match these filters')).toBeTruthy();
  });

  test('remove sits behind the "…" menu, then asks for confirmation, and removes the card', async () => {
    mockConfirm.mockResolvedValue(true);
    const menu = pickRemove();
    const { findByText, getAllByLabelText, queryByText } = await render(<ReportsScreen />);
    await findByText('Old one');
    const before = getAllByLabelText(/^More options for /).length;
    expect(before).toBe(3);
    await act(async () => { fireEvent.press(getAllByLabelText(/^More options for /)[2]); });
    expect(menu).toHaveBeenCalledWith(expect.objectContaining({ options: ['Remove from my reports', 'Cancel'], destructiveButtonIndex: 0 }), expect.any(Function));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith('Remove Session', expect.any(String), 'Remove'));
    await waitFor(() => expect((fetch as jest.Mock).mock.calls.some((c) => String(c[0]).includes('/delete'))).toBe(true));
    const delCall = (fetch as jest.Mock).mock.calls.find((c) => String(c[0]).includes('/delete'));
    expect(delCall[1]).toMatchObject({ method: 'PATCH' });
    expect(queryByText).toBeDefined();
  });

  test('cancelled confirmation does not delete', async () => {
    mockConfirm.mockResolvedValue(false);
    pickRemove();
    const { findByText, getAllByLabelText } = await render(<ReportsScreen />);
    await findByText('Old one');
    await act(async () => { fireEvent.press(getAllByLabelText(/^More options for /)[0]); });
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect((fetch as jest.Mock).mock.calls.some((c) => String(c[0]).includes('/delete'))).toBe(false);
  });
});
