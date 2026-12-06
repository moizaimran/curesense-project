import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import FilterChips from '../components/reports/FilterChips';
import FilterPanel from '../components/reports/FilterPanel';
import NoResults from '../components/reports/NoResults';
import StatusTabs from '../components/reports/StatusTabs';
import { activeChips, buildQuery, DEFAULT_FILTERS, hasAnyFilter, ReportFilters, StatusTab } from '../utils/reportFilters';

const f = (patch: Partial<ReportFilters>): ReportFilters => ({ ...DEFAULT_FILTERS, ...patch });
const q = (filters: ReportFilters) => Object.fromEntries(new URLSearchParams(buildQuery(filters)));

describe('buildQuery', () => {
  test('defaults send only paging + sort', () => {
    expect(q(DEFAULT_FILTERS)).toEqual({ page: '1', limit: '50', sort: 'newest' });
  });

  test('status + when + appointment + search work together', () => {
    expect(q(f({ status: 'completed', range: 'last_7_days', appointment: 'has', q: '  back ' }))).toEqual({
      page: '1', limit: '50', sort: 'newest', status: 'completed', range: 'last_7_days', appointment: 'has', q: 'back',
    });
  });

  test('"Expired" tab maps to the ended status (expired + failed)', () => {
    expect(q(f({ status: 'ended' })).status).toBe('ended');
  });
});

describe('chips', () => {
  test('one plain-language chip per panel filter', () => {
    const chips = activeChips(f({ range: 'previous_month', appointment: 'not_booked', sort: 'oldest' }));
    expect(chips.map((c) => c.label)).toEqual(['Last month', 'No appointment', 'Oldest first']);
  });
  test('status tab and search are not chips (they are visible already)', () => {
    expect(activeChips(f({ status: 'completed', q: 'x' }))).toEqual([]);
  });
  test('hasAnyFilter', () => {
    expect(hasAnyFilter(DEFAULT_FILTERS)).toBe(false);
    expect(hasAnyFilter(f({ status: 'in_progress' }))).toBe(true);
    expect(hasAnyFilter(f({ q: '   ' }))).toBe(false);
  });
});

describe('components', () => {
  test('StatusTabs: All / Completed / In Progress / Expired with counts', async () => {
    const onChange = jest.fn();
    const { getByLabelText } = await render(
      <StatusTabs<StatusTab> value="all" counts={{ all: 7, completed: 4, in_progress: 1, ended: 2 }} onChange={onChange} />,
    );
    expect(getByLabelText('All, 7')).toBeTruthy();
    expect(getByLabelText('In Progress, 1')).toBeTruthy();
    await fireEvent.press(getByLabelText('Expired, 2'));
    expect(onChange).toHaveBeenCalledWith('ended');
  });

  test('FilterPanel shows only the simple choices and toggles them', async () => {
    const set = jest.fn();
    const { getByText, queryByText } = await render(
      <FilterPanel filters={f({ range: 'today' })} set={set} onReset={jest.fn()} />,
    );
    await fireEvent.press(getByText('Today'));                 // tapping the active one clears it
    expect(set).toHaveBeenCalledWith({ range: '', from: '', to: '' });
    await fireEvent.press(getByText('Appointment booked'));
    expect(set).toHaveBeenCalledWith({ appointment: 'has' });
    await fireEvent.press(getByText('Oldest first'));
    expect(set).toHaveBeenCalledWith({ sort: 'oldest' });

    for (const gone of ['Body part', 'Symptom', 'Consultation type', 'Doctor specialty']) {
      expect(queryByText(gone)).toBeNull();
    }
  });

  test('FilterChips remove one chip or clear all', async () => {
    const onRemove = jest.fn();
    const onClearAll = jest.fn();
    const chips = activeChips(f({ range: 'this_month', appointment: 'has' }));
    const { getByLabelText, getByText } = await render(<FilterChips chips={chips} onRemove={onRemove} onClearAll={onClearAll} />);
    await fireEvent.press(getByLabelText('Remove filter This month'));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ key: 'range', reset: { range: '' } }));
    await fireEvent.press(getByText('Clear all'));
    expect(onClearAll).toHaveBeenCalled();
  });

  test('FilterChips renders nothing when no filters', async () => {
    const { toJSON } = await render(<FilterChips chips={[]} onRemove={jest.fn()} onClearAll={jest.fn()} />);
    expect(toJSON()).toBeNull();
  });

  test('NoResults resets filters', async () => {
    const onReset = jest.fn();
    const { getByText } = await render(<NoResults onReset={onReset} />);
    await fireEvent.press(getByText('Reset filters'));
    expect(onReset).toHaveBeenCalled();
  });
});

describe('Referred to filter', () => {
  const { NOT_REFERRED } = require('../utils/reportFilters');

  test('a specialist maps to specialty=…, "Not referred" maps to referral=not_referred', () => {
    expect(q(f({ referred_to: 'Cardiologist' }))).toMatchObject({ specialty: 'Cardiologist' });
    expect(q(f({ referred_to: NOT_REFERRED }))).toMatchObject({ referral: 'not_referred' });
    expect(q(f({ referred_to: NOT_REFERRED })).specialty).toBeUndefined();
  });

  test('chips read naturally', () => {
    expect(activeChips(f({ referred_to: 'Cardiologist' }))[0].label).toBe('Referred to Cardiologist');
    expect(activeChips(f({ referred_to: NOT_REFERRED }))[0].label).toBe('Not referred');
  });

  test('panel lists the specialists from the patient\'s reports plus "Not referred"; tapping again clears', async () => {
    const set = jest.fn();
    const { getByText } = await render(
      <FilterPanel filters={f({ referred_to: 'Cardiologist' })} set={set} onReset={jest.fn()}
        referredOptions={['Cardiologist', 'Orthopedic Surgeon']} />,
    );
    expect(getByText('Referred to')).toBeTruthy();
    await fireEvent.press(getByText('Orthopedic Surgeon'));
    expect(set).toHaveBeenCalledWith({ referred_to: 'Orthopedic Surgeon' });
    await fireEvent.press(getByText('Not referred'));
    expect(set).toHaveBeenCalledWith({ referred_to: NOT_REFERRED });
    await fireEvent.press(getByText('Cardiologist'));          // active one → clears
    expect(set).toHaveBeenCalledWith({ referred_to: '' });
  });

  test('hidden when the patient has never been referred', async () => {
    const { queryByText } = await render(<FilterPanel filters={DEFAULT_FILTERS} set={jest.fn()} onReset={jest.fn()} />);
    expect(queryByText('Referred to')).toBeNull();
  });
});
