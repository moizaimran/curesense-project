import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import DateRangeCalendar from '../components/reports/DateRangeCalendar';
import FilterPanel from '../components/reports/FilterPanel';
import { addMonths, monthGrid, prettyDate, todayPk } from '../utils/calendar';
import { activeChips, buildQuery, DEFAULT_FILTERS, ReportFilters } from '../utils/reportFilters';

const f = (patch: Partial<ReportFilters>): ReportFilters => ({ ...DEFAULT_FILTERS, ...patch });
const q = (filters: ReportFilters) => Object.fromEntries(new URLSearchParams(buildQuery(filters)));

describe('calendar helpers', () => {
  test('month grid starts on Monday', () => {
    const nov = monthGrid('2026-11');           // 1 Nov 2026 is a Sunday
    expect(nov.slice(0, 7)).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(nov.filter(Boolean)).toHaveLength(30);
    expect(monthGrid('2028-02').filter(Boolean)).toHaveLength(29); // leap year
  });
  test('month navigation across years', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
  test('today in Pakistan (UTC+5)', () => {
    expect(todayPk(new Date('2026-11-24T19:30:00Z'))).toBe('2026-11-25');
  });
  test('pretty dates', () => {
    expect(prettyDate('2026-11-05')).toBe('5 Nov 2026');
  });
});

describe('custom dates + time in the query', () => {
  test('custom range only sent once a start day is picked; one day = from and to', () => {
    expect(q(f({ range: 'custom' })).range).toBeUndefined();
    expect(q(f({ range: 'custom', from: '2026-11-10' }))).toMatchObject({ range: 'custom', from: '2026-11-10', to: '2026-11-10' });
    expect(q(f({ range: 'custom', from: '2026-11-10', to: '2026-11-20' }))).toMatchObject({ from: '2026-11-10', to: '2026-11-20' });
  });
  test('time of day', () => {
    expect(q(f({ time_slot: 'evening' })).time_slot).toBe('evening');
  });
  test('works together with everything else', () => {
    expect(q(f({ status: 'completed', range: 'custom', from: '2026-11-01', to: '2026-11-07', time_slot: 'morning', appointment: 'has' })))
      .toMatchObject({ status: 'completed', range: 'custom', from: '2026-11-01', to: '2026-11-07', time_slot: 'morning', appointment: 'has' });
  });
  test('chips show readable dates and time', () => {
    expect(activeChips(f({ range: 'custom', from: '2026-11-10', to: '2026-11-20', time_slot: 'night' })).map((c) => c.label))
      .toEqual(['10 Nov 2026 – 20 Nov 2026', 'Night']);
    expect(activeChips(f({ range: 'custom', from: '2026-11-10' }))[0].label).toBe('10 Nov 2026');
    expect(activeChips(f({ range: 'custom' }))).toEqual([]);   // nothing picked yet
  });
});

describe('DateRangeCalendar', () => {
  const render2 = (props: Partial<React.ComponentProps<typeof DateRangeCalendar>>) =>
    render(<DateRangeCalendar from="" to="" today="2026-11-24" onChange={jest.fn()} {...props} />);

  test('first tap sets the start, second tap the end', async () => {
    const onChange = jest.fn();
    const { getByLabelText, rerender } = await render2({ onChange });
    await fireEvent.press(getByLabelText('10 Nov 2026'));
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-10', to: '' });

    await rerender(<DateRangeCalendar from="2026-11-10" to="" today="2026-11-24" onChange={onChange} />);
    await fireEvent.press(getByLabelText('20 Nov 2026'));
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-10', to: '2026-11-20' });
  });

  test('picking an earlier end day swaps the range', async () => {
    const onChange = jest.fn();
    const { getByLabelText } = await render2({ from: '2026-11-20', onChange });
    await fireEvent.press(getByLabelText('3 Nov 2026'));
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-03', to: '2026-11-20' });
  });

  test('future days are disabled; next month is blocked from the current month', async () => {
    const onChange = jest.fn();
    const { getByLabelText } = await render2({ onChange });
    await fireEvent.press(getByLabelText('28 Nov 2026'));
    expect(onChange).not.toHaveBeenCalled();
    expect(getByLabelText('Next month')).toBeDisabled();
  });

  test('can go back to previous months', async () => {
    const { getByLabelText, getByText } = await render2({});
    await fireEvent.press(getByLabelText('Previous month'));
    expect(getByText('October 2026')).toBeTruthy();
  });

  test('hint guides the patient', async () => {
    const { getByText } = await render2({ from: '2026-11-10' });
    expect(getByText('From 10 Nov 2026 — now tap the last day')).toBeTruthy();
  });
});

describe('FilterPanel: dates and time', () => {
  test('"Pick dates" opens the calendar; choosing a preset clears picked dates', async () => {
    const set = jest.fn();
    const { getByText, queryByText, rerender } = await render(<FilterPanel filters={DEFAULT_FILTERS} set={set} onReset={jest.fn()} />);
    expect(queryByText('Tap the first day')).toBeNull();
    await fireEvent.press(getByText('Pick dates'));
    expect(set).toHaveBeenCalledWith({ range: 'custom', from: '', to: '' });

    await rerender(<FilterPanel filters={f({ range: 'custom' })} set={set} onReset={jest.fn()} />);
    expect(getByText('Tap the first day')).toBeTruthy();

    await fireEvent.press(getByText('Last 7 days'));
    expect(set).toHaveBeenLastCalledWith({ range: 'last_7_days', from: '', to: '' });
  });

  test('time of day pills with their hours', async () => {
    const set = jest.fn();
    const { getByText } = await render(<FilterPanel filters={DEFAULT_FILTERS} set={set} onReset={jest.fn()} />);
    expect(getByText('6 AM – 12 PM')).toBeTruthy();
    expect(getByText('9 PM – 6 AM')).toBeTruthy();
    await fireEvent.press(getByText('Evening'));
    expect(set).toHaveBeenCalledWith({ time_slot: 'evening' });
  });
});
