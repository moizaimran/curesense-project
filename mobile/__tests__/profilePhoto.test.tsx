import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@/utils/storage', () => ({ getAuthToken: jest.fn().mockResolvedValue('tok') }));
jest.mock('@/constants/api', () => ({ API_URL: 'http://api' }));
jest.mock('@/utils/pickImage', () => {
  const actual = jest.requireActual('@/utils/pickImage');
  return { ...actual, pickPhoto: jest.fn() };
});

import { photoProblem, pickPhoto } from '@/utils/pickImage';
import ProfilePhotoPicker, { initialsOf } from '../components/settings/ProfilePhotoPicker';

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ photo_url: 'https://cdn/p.png' }) }));
});

describe('photo rules', () => {
  test('only JPG/PNG/WebP under 3 MB', () => {
    expect(photoProblem('image/png', 1000)).toBe('');
    expect(photoProblem('application/pdf', 1000)).toMatch(/JPG, PNG or WebP/);
    expect(photoProblem('image/jpeg', 3 * 1024 * 1024 + 1)).toMatch(/under 3 MB/);
  });
  test('initials', () => {
    expect(initialsOf('Ali Raza Khan')).toBe('AR');
    expect(initialsOf('')).toBe('?');
  });
});

describe('ProfilePhotoPicker', () => {
  test('no photo: initials + Add photo; picking uploads and reports the new URL', async () => {
    (pickPhoto as jest.Mock).mockResolvedValue({ base64: 'AAAA', mimeType: 'image/png', uri: 'file://x' });
    const onChange = jest.fn();
    const { getByText, findByText } = await render(<ProfilePhotoPicker photoUrl="" name="Ali Khan" onChange={onChange} />);
    expect(getByText('AK')).toBeTruthy();
    await fireEvent.press(getByText('Add photo'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('https://cdn/p.png'));
    const [url, init] = (fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('http://api/api/auth/me/photo');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ image_base64: 'AAAA' });
    expect(await findByText('Photo updated.')).toBeTruthy();
  });

  test('cancelled picker does nothing', async () => {
    (pickPhoto as jest.Mock).mockResolvedValue(null);
    const onChange = jest.fn();
    const { getByText } = await render(<ProfilePhotoPicker photoUrl="" name="Ali" onChange={onChange} />);
    await fireEvent.press(getByText('Add photo'));
    await waitFor(() => expect(pickPhoto).toHaveBeenCalled());
    expect(fetch).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a bad file shows the reason', async () => {
    (pickPhoto as jest.Mock).mockRejectedValue(new Error('Photo must be under 3 MB.'));
    const { getByText, findByText } = await render(<ProfilePhotoPicker photoUrl="" name="Ali" onChange={jest.fn()} />);
    await fireEvent.press(getByText('Add photo'));
    expect(await findByText('Photo must be under 3 MB.')).toBeTruthy();
  });

  test('with a photo: shows it, and Remove clears it', async () => {
    (globalThis as any).fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ photo_url: '' }) }));
    const onChange = jest.fn();
    const { getByLabelText, getByText } = await render(<ProfilePhotoPicker photoUrl="https://cdn/p.png" name="Ali" onChange={onChange} />);
    expect(getByLabelText('Your profile photo')).toBeTruthy();
    await fireEvent.press(getByText('Remove photo'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(''));
    expect((fetch as jest.Mock).mock.calls[0][1].method).toBe('DELETE');
  });
});
