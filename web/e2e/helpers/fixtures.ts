import { DOCTOR } from './backend';

// Fake API data shared by the browser tests. Checked against the real API's
// contracts (../../../contracts/*.schema.json) by src/__tests__/contracts.test.js,
// so these fakes can't drift from what the backend actually returns.

export const PATIENT = { _id: 'p-1', name: 'Jane Patient', dob: '1992-04-12', gender: 'female', contact: { email: 'jane@example.com' } };

/** GET /api/appointments/:id — an ongoing case as the doctor sees it */
export const CONFIRMED_APPOINTMENT = {
  _id: 'appt-1',
  status: 'confirmed',
  doctor_viewed: true,
  has_unread_patient_query: false,
  patient_id: PATIENT,
  doctor_id: { _id: 'dp-1', specialty: 'Cardiologist', hospital_clinic: 'PIMS', user_id: { name: DOCTOR.name } },
  report_id: 'rep-1',
  requested_slot: { date: '2027-01-04', start_time: '09:00', end_time: '09:30' },
  queries: [{ _id: 'q-1', sender: 'doctor', message: 'How is the chest pain today?', created_at: '2027-01-04T09:05:00Z', read: true }],
  test_uploads: [],
};

/** GET /api/reports/:id — the AI report as the doctor sees it */
export const REPORT = {
  _id: 'rep-1',
  session_id: 's-1',
  patient_id: 'p-1',
  generated_at: '2027-01-03T18:00:00Z',
  emergency_warning: { triggered: true, reason: 'Crushing chest pain radiating to the arm with sweating', message: 'Call 1122 now.' },
  interpreted_diagnoses: [
    { disease: 'Acute myocardial infarction', icdCode: 'I21.9', plausibility: 'likely', clinicalReason: 'Exertional crushing pain with radiation and sweating', patientNote: '' },
  ],
  doctor_report: { patientComplaintSummary: 'Crushing central chest pain for 40 minutes.', ragSummary: 'Findings consistent with acute coronary syndrome.' },
};

/** One item of GET /api/appointments/admin — a booking waiting for review */
export const PENDING_APPOINTMENT = {
  _id: 'appt-1',
  status: 'pending_admin_review',
  patient_id: PATIENT,
  doctor_id: { _id: 'dp-1', specialty: 'Cardiologist', hospital_clinic: 'PIMS', pmdc_number: 'PMDC-001', location: { city: 'Islamabad' }, user_id: { name: 'Dr Sara Ahmed' } },
  requested_slot: { date: '2027-01-04', start_time: '09:00', end_time: '09:30' },
  payment: { required: false, amount: 0, status: 'not_required', method: null },
};
