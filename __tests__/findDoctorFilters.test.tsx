import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { cleanFee, customFeeProblem, feeIsActive, feeParams } from '../utils/feeFilter';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/utils/storage', () => ({ getAuthToken: jest.fn().mockResolvedValue('tok') }));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import FindDoctorScreen from '../app/(patient)/find-doctor';

describe('fee helpers', () => {
  test('cleanFee keeps digits only', () => {
    expect(cleanFee('Rs 1,500')).toBe('1500');
    expect(cleanFee('abc')).toBe('');
  });
  test('presets map to max_fee; custom maps to min/max', () => {
    expect(feeParams('2000', '', '')).toEqual({ max_fee: '2000' });
    expect(feeParams('custom', '800', '2500')).toEqual({ min_fee: '800', max_fee: '2500' });
    expect(feeParams('custom', '800', '')).toEqual({ min_fee: '800' });
    expect(feeParams('custom', '', '')).toEqual({});
    expect(feeParams('', '1', '2')).toEqual({});
  });
  test('min above max is a problem and is not applied', () => {
    expect(customFeeProblem('3000', '1000')).toMatch(/can't be more/);
    expect(feeParams('custom', '3000', '1000')).toEqual({});
    expect(feeIsActive('custom', '3000', '1000')).toBe(false);
  });
});

const doctor = (over: object) => ({
  _id: 'd1', user_id: { name: 'Sara Ahmed' }, specialty: 'General Physician', sub_specialty: '', gender: 'female',
  location: { city: 'Islamabad', country: 'PK' }, contact: { phone: '', email: '' }, education: [], experience_years: 8,
  hospital_clinic: 'CureSense Clinic', rating: { average: 5, count: 2 }, consultation_fee: 1500, ...over,
});

const lastUrl = () => {
  const calls = (fetch as jest.Mock).mock.calls;
  return new URL(calls[calls.length - 1][0]);
};

beforeEach(() => {
  (globalThis as any).fetch = jest.fn(() => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ total: 2, results: [doctor({}), doctor({ _id: 'd2', user_id: { name: 'Bilal' }, profile_photo_url: 'https://cdn/bilal.jpg' })] }),
  }));
});

describe('Find Doctor screen', () => {
  test("shows a doctor's photo when they have one, initials otherwise", async () => {
    const { findByLabelText, getByText } = await render(<FindDoctorScreen />);
    expect(await findByLabelText('Photo of Dr. Bilal')).toBeTruthy();
    expect(getByText('S')).toBeTruthy();
  });

  test('rating options include 5★ down to 1★ & up', async () => {
    const { findByText, getByText } = await render(<FindDoctorScreen />);
    await fireEvent.press(await findByText('Filters'));
    for (const label of ['5★', '4★ & up', '3★ & up', '2★ & up', '1★ & up']) expect(getByText(label)).toBeTruthy();
    await fireEvent.press(getByText('5★'));
    await waitFor(() => expect(lastUrl().searchParams.get('min_rating')).toBe('5'), { timeout: 2000 });
  });

  test('custom fee: typed min and max are sent; a reversed range is flagged and ignored', async () => {
    const { findByText, getByText, getByLabelText, queryByText } = await render(<FindDoctorScreen />);
    await fireEvent.press(await findByText('Filters'));
    await fireEvent.press(getByText('Custom'));

    await fireEvent.changeText(getByLabelText('Minimum fee in rupees'), 'Rs 1,000');
    await fireEvent.changeText(getByLabelText('Maximum fee in rupees'), '2500');
    await waitFor(() => {
      const u = lastUrl();
      expect(u.searchParams.get('min_fee')).toBe('1000');
      expect(u.searchParams.get('max_fee')).toBe('2500');
    }, { timeout: 2000 });
    expect(queryByText(/can't be more/)).toBeNull();

    await fireEvent.changeText(getByLabelText('Minimum fee in rupees'), '5000');
    expect(getByText("Minimum fee can't be more than the maximum.")).toBeTruthy();
    await waitFor(() => expect(lastUrl().searchParams.get('min_fee')).toBeNull(), { timeout: 2000 });
  });
});
