import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const ReactLib = require('react');
  return {
    useRouter: () => ({ push: mockPush, navigate: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void) => ReactLib.useEffect(cb, []),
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
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: jest.fn() }));

import AppointmentsScreen from '../app/(patient)/(tabs)/chat';
import ScanScreen from '../app/(patient)/(tabs)/scan';

const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });

beforeEach(() => jest.clearAllMocks());

// ── Appointments ────────────────────────────────────────────────────────────

const appt = (id: string, status: string, date: string, start: string, specialty = 'General Physician') => ({
  _id: id, status, has_unread_patient_query: false, report_id: null, feedback: null, queries: [],
  requested_slot: { date, start_time: start, end_time: '10:00' },
  doctor_id: { _id: 'd', specialty, hospital_clinic: 'CureSense Clinic', user_id: { name: 'Dr. Sara Ahmed' } },
});

describe('Appointments screen filters', () => {
  beforeEach(() => {
    (globalThis as any).fetch = jest.fn(() => ok([
      appt('a1', 'completed', '2026-11-22', '09:30'),
      appt('a2', 'completed', '2026-11-22', '18:00', 'Cardiology'),
      appt('a3', 'confirmed', '2026-11-21', '09:30'),
    ]));
  });

  test('tabs and cards unchanged; search narrows and the match count shows', async () => {
    const { findByLabelText, getByText, getAllByText } = await render(<AppointmentsScreen />);
    const search = await findByLabelText('Search appointments');
    await fireEvent.press(getByText('Completed'));
    expect(getAllByText(/CureSense Clinic/)).toHaveLength(2);

    await fireEvent.changeText(search, 'cardio');
    await waitFor(() => expect(getAllByText(/CureSense Clinic/)).toHaveLength(1), { timeout: 2000 });
    expect(getByText('1 of 3 appointments match')).toBeTruthy();
    expect(getByText(/Cardiology, CureSense/)).toBeTruthy();
  });

  test('time-of-day filter from the panel, with a removable chip', async () => {
    const { findByLabelText, getByText, getAllByText, getByLabelText } = await render(<AppointmentsScreen />);
    await fireEvent.press(await findByLabelText('Filters'));
    await fireEvent.press(getByText('Completed'));
    await fireEvent.press(getByText('Evening'));
    expect(getAllByText(/CureSense Clinic/)).toHaveLength(1);
    await fireEvent.press(getByLabelText('Remove filter Evening'));
    expect(getAllByText(/CureSense Clinic/)).toHaveLength(2);
  });

  test('no matches shows the empty state with reset', async () => {
    const { findByLabelText, findByText } = await render(<AppointmentsScreen />);
    await fireEvent.changeText(await findByLabelText('Search appointments'), 'zzz');
    await fireEvent.press(await findByText('Reset filters', {}, { timeout: 2000 }));
    expect(await findByLabelText('Search appointments')).toHaveProp('value', '');
  });

  test('opening a card still goes to the appointment', async () => {
    const { findAllByText } = await render(<AppointmentsScreen />);
    await fireEvent.press((await findAllByText(/CureSense Clinic/))[0]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(patient)/appointment-detail', params: { appointment_id: 'a3' } });
  });
});

// ── Scans ───────────────────────────────────────────────────────────────────

const scan = (id: string, type: string, status: string, created_at: string) => ({
  id, upload_type: type, status, created_at, original_filename: `${id}.png`, model_used: '', analysis_result: null,
  flagged_abnormal: false, error_message: '',
});

describe('Scan screen filters', () => {
  beforeEach(() => {
    (globalThis as any).fetch = jest.fn((url: string, init?: { method?: string }) =>
      init?.method === 'PATCH' ? ok({}) : ok([
        scan('blood-report', 'pdf', 'complete', '2026-11-24T04:00:00Z'),
        scan('chest-xray', 'xray', 'complete', '2026-11-23T04:00:00Z'),
        scan('hand-xray', 'xray', 'error', '2026-11-22T04:00:00Z'),
      ]));
  });

  test('type tabs with counts', async () => {
    const { findByLabelText, getByText, queryByText } = await render(<ScanScreen />);
    await fireEvent.press(await findByLabelText('X-ray, 2'));
    expect(getByText('chest-xray.png')).toBeTruthy();
    expect(queryByText('blood-report.png')).toBeNull();
    expect(getByText('2 of 3 scans match')).toBeTruthy();
  });

  test("result filter: couldn't analyse", async () => {
    const { findByLabelText, getByText, queryByText } = await render(<ScanScreen />);
    await fireEvent.press(await findByLabelText('Filters'));
    await fireEvent.press(getByText("Couldn't analyse"));
    expect(getByText('hand-xray.png')).toBeTruthy();
    expect(queryByText('chest-xray.png')).toBeNull();
  });

  // Rows no longer carry a bin: removing happens inside the scan's result
  const openAndRemove = async (r: Awaited<ReturnType<typeof render>>) => {
    await act(async () => { fireEvent.press((await r.findAllByLabelText(/^blood-report\.png/))[0]); });
    await act(async () => { fireEvent.press(await r.findByLabelText('Remove from history')); });
  };

  test('remove (from the result) asks to confirm and calls the API', async () => {
    mockConfirm.mockResolvedValue(true);
    const r = await render(<ScanScreen />);
    const { queryByText } = r;
    expect(r.queryAllByLabelText('Remove scan')).toHaveLength(0);
    await openAndRemove(r);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith('Remove scan?', expect.any(String), 'Remove'));
    await waitFor(() => expect((fetch as jest.Mock).mock.calls.some((c) => String(c[0]).includes('/delete'))).toBe(true));
    expect(queryByText('blood-report.png')).toBeNull();
  });

  test('cancelled confirm keeps the scan', async () => {
    mockConfirm.mockResolvedValue(false);
    const r = await render(<ScanScreen />);
    await openAndRemove(r);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(r.getAllByText('blood-report.png').length).toBeGreaterThan(0);
    expect((fetch as jest.Mock).mock.calls.some((c) => String(c[0]).includes('/delete'))).toBe(false);
  });
});

describe('Scan history paging', () => {
  test('loads older scans 20 at a time when the list reaches its end', async () => {
    const page1 = Array.from({ length: 20 }, (_, i) => scan(`new-${i}`, 'pdf', 'complete', `2026-11-${String(28 - Math.floor(i / 2)).padStart(2, '0')}T04:00:00Z`));
    const page2 = [scan('oldest', 'xray', 'complete', '2026-10-01T04:00:00Z')];
    (globalThis as any).fetch = jest.fn((url: string) => ok(String(url).includes('before=') ? page2 : page1));

    const r = await render(<ScanScreen />);
    await r.findByText('new-0.png');
    expect((fetch as jest.Mock).mock.calls[0][0]).toBe('http://api/api/images?limit=20');

    const reachEnd = () => act(async () => { fireEvent(r.getByTestId('scan-history'), 'onEndReached'); });
    await reachEnd();
    await waitFor(() => expect((fetch as jest.Mock).mock.calls.some((c) => String(c[0]) === 'http://api/api/images?limit=20&before=new-19')).toBe(true));
    expect(r.getByLabelText('All, 21')).toBeTruthy();

    // A short page means there's nothing older: no further requests
    const calls = (fetch as jest.Mock).mock.calls.length;
    await reachEnd();
    expect((fetch as jest.Mock).mock.calls.length).toBe(calls);
  });
});
