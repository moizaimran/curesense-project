import { applyAppointmentFilters, appointmentChips, DEFAULT_APPT_FILTERS, specialtiesIn } from '../utils/appointmentFilters';
import { hmToMinutes, matchesDate, matchesTime, pkParts } from '../utils/listFilters';
import { applyScanFilters, byType, DEFAULT_SCAN_FILTERS, scanChips } from '../utils/scanFilters';

const TODAY = '2026-11-25';

describe('shared date/time helpers', () => {
  test('Pakistan time parts', () => {
    expect(pkParts('2026-11-24T19:30:00Z')).toEqual({ date: '2026-11-25', minutes: 30 });
  });
  test('date presets incl. upcoming and calendar ranges', () => {
    expect(matchesDate('2026-12-01', 'upcoming', '', '', TODAY)).toBe(true);
    expect(matchesDate('2026-11-24', 'upcoming', '', '', TODAY)).toBe(false);
    expect(matchesDate('2026-11-19', 'last_7_days', '', '', TODAY)).toBe(true);
    expect(matchesDate('2026-11-18', 'last_7_days', '', '', TODAY)).toBe(false);
    expect(matchesDate('2026-10-31', 'previous_month', '', '', TODAY)).toBe(true);
    expect(matchesDate('2026-11-10', 'custom', '2026-11-10', '', TODAY)).toBe(true);   // single day
    expect(matchesDate('2026-11-11', 'custom', '2026-11-10', '', TODAY)).toBe(false);
    expect(matchesDate('2026-11-15', 'custom', '', '', TODAY)).toBe(true);            // nothing picked yet
  });
  test('time slots (night wraps midnight)', () => {
    expect(matchesTime(hmToMinutes('09:30'), 'morning')).toBe(true);
    expect(matchesTime(hmToMinutes('12:00'), 'morning')).toBe(false);
    expect(matchesTime(hmToMinutes('23:15'), 'night')).toBe(true);
    expect(matchesTime(hmToMinutes('02:00'), 'night')).toBe(true);
    expect(matchesTime(NaN, 'evening')).toBe(false);
  });
});

const appt = (id: string, date: string, start: string, specialty: string, extra: object = {}) => ({
  _id: id, status: 'completed', has_unread_patient_query: false,
  requested_slot: { date, start_time: start, end_time: '00:00' },
  doctor_id: { specialty, hospital_clinic: 'CureSense Clinic', user_id: { name: `Dr. ${id}` } },
  ...extra,
});

describe('appointment filters', () => {
  const list = [
    appt('Sara', '2026-11-22', '09:30', 'General Physician'),
    appt('Bilal', '2026-11-22', '11:00', 'Cardiology'),
    appt('Hina', '2026-11-30', '18:00', 'General Physician', { status: 'confirmed' }),
    appt('Ali', '2026-10-05', '10:00', 'Dermatology', { has_unread_patient_query: true }),
  ];
  const run = (patch: object) => applyAppointmentFilters(list, { ...DEFAULT_APPT_FILTERS, ...patch }, TODAY).map((a) => a._id);

  test('newest first by date, unread reply kept on top', () => {
    expect(run({})).toEqual(['Ali', 'Hina', 'Bilal', 'Sara']);
  });
  test('upcoming, last month, picked dates', () => {
    expect(run({ range: 'upcoming' })).toEqual(['Hina']);
    expect(run({ range: 'previous_month' })).toEqual(['Ali']);
    expect(run({ range: 'custom', from: '2026-11-22' })).toEqual(['Bilal', 'Sara']);
  });
  test('time of day uses the slot start time', () => {
    expect(run({ time_slot: 'morning' })).toEqual(['Ali', 'Bilal', 'Sara']);
    expect(run({ time_slot: 'evening' })).toEqual(['Hina']);
  });
  test('specialty + search by doctor name / hospital', () => {
    expect(run({ specialty: 'Cardiology' })).toEqual(['Bilal']);
    expect(run({ q: 'dr. hina' })).toEqual(['Hina']);
    expect(run({ q: 'curesense' })).toHaveLength(4);
  });
  test('combined + oldest', () => {
    expect(run({ specialty: 'General Physician', time_slot: 'morning', sort: 'oldest' })).toEqual(['Sara']);
    expect(run({ sort: 'oldest' })).toEqual(['Ali', 'Sara', 'Bilal', 'Hina']);
  });
  test('chips + specialty options', () => {
    expect(appointmentChips({ ...DEFAULT_APPT_FILTERS, range: 'upcoming', time_slot: 'night', specialty: 'Cardiology', sort: 'oldest' }).map((c) => c.label))
      .toEqual(['Upcoming', 'Night', 'Cardiology', 'Oldest first']);
    expect(specialtiesIn(list)).toEqual(['Cardiology', 'Dermatology', 'General Physician']);
  });
});

describe('scan filters', () => {
  const scan = (id: string, type: string, status: string, createdAt: string, extra: object = {}) =>
    ({ id, upload_type: type, status, created_at: createdAt, original_filename: `${id}.pdf`, flagged_abnormal: false, ...extra });
  const items = [
    scan('blood-test', 'pdf', 'complete', '2026-11-25T04:00:00Z'),                          // 09:00 PKT today
    scan('chest-xray', 'xray', 'complete', '2026-11-24T16:00:00Z', { flagged_abnormal: true }), // 21:00 PKT
    scan('knee-mri', 'ct_mri', 'processing', '2026-11-20T08:00:00Z'),
    scan('old-xray', 'xray', 'error', '2026-10-02T08:00:00Z'),
  ];
  const run = (patch: object) => applyScanFilters(items, { ...DEFAULT_SCAN_FILTERS, ...patch }, TODAY).map((i) => i.id);

  test('newest first; oldest', () => {
    expect(run({})).toEqual(['blood-test', 'chest-xray', 'knee-mri', 'old-xray']);
    expect(run({ sort: 'oldest' })[0]).toBe('old-xray');
  });
  test('result states', () => {
    expect(run({ result: 'ready' })).toEqual(['blood-test', 'chest-xray']);
    expect(run({ result: 'attention' })).toEqual(['chest-xray']);
    expect(run({ result: 'analysing' })).toEqual(['knee-mri']);
    expect(run({ result: 'failed' })).toEqual(['old-xray']);
  });
  test('uploaded date + time of day (Pakistan time)', () => {
    expect(run({ range: 'today' })).toEqual(['blood-test']);
    expect(run({ range: 'previous_month' })).toEqual(['old-xray']);
    expect(run({ time_slot: 'night' })).toEqual(['chest-xray']);
  });
  test('search by file name and type tabs', () => {
    expect(run({ q: 'XRAY' })).toEqual(['chest-xray', 'old-xray']);
    const filtered = applyScanFilters(items, DEFAULT_SCAN_FILTERS, TODAY);
    expect(byType(filtered, 'xray').map((i) => i.id)).toEqual(['chest-xray', 'old-xray']);
    expect(byType(filtered, 'all')).toHaveLength(4);
  });
  test('chips', () => {
    expect(scanChips({ ...DEFAULT_SCAN_FILTERS, result: 'attention', range: 'last_7_days' }).map((c) => c.label))
      .toEqual(['Needs attention', 'Last 7 days']);
  });
});
