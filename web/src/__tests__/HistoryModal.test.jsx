// =============================================================================
// HistoryModal.test.jsx
//
// Covers the Visit History modal shown to doctors on a patient case.
// Tests: AI history banner, per-visit complaint/prescription display,
// discharge summary lazy-fetch, filtering by doctor, edge cases.
// =============================================================================

import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import HistoryModal from "../components/CaseDiagnosis/HistoryModal";

vi.mock("../utils/api", () => ({
    api: { get: vi.fn() },
}));

import { api } from "../utils/api";

const TOKEN   = "test-token";
const PATIENT = "patient-id-1";
const DOCTOR  = "doctor-profile-id-1";

const SLOT = { date: "2026-11-01", start_time: "10:00", end_time: "10:30" };

const APPOINTMENTS = [
    { _id: "appt-1", status: "completed",  requested_slot: SLOT },
    { _id: "appt-2", status: "confirmed",  requested_slot: SLOT },
    { _id: "appt-3", status: "cancelled",  requested_slot: SLOT },
];

const DISCHARGE = {
    summary: "Patient presented with sore throat.",
    source_snapshot: {
        patient_complaint_summary: "3-day sore throat, 6/10 severity, worse at night.",
        prescription_items: [
            { medicine: "Amoxicillin", strength: "500mg" },
            { medicine: "Paracetamol", strength: "1g" },
        ],
    },
};

function mount(props = {}) {
    return render(
        <HistoryModal
            patientId={PATIENT}
            patientName="Ali Khan"
            doctorProfileId={DOCTOR}
            token={TOKEN}
            onClose={vi.fn()}
            {...props}
        />
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});

// ── Rendering basics ──────────────────────────────────────────────────────────

test("renders modal header with patient name", async () => {
    api.get.mockResolvedValueOnce([]);
    mount();
    expect(screen.getByText("Visit History")).toBeInTheDocument();
    expect(screen.getByText(/Ali Khan/)).toBeInTheDocument();
});

test("shows loading state initially", () => {
    api.get.mockReturnValue(new Promise(() => {})); // never resolves
    mount();
    expect(screen.getByText("Loading history…")).toBeInTheDocument();
});

test("shows empty state when no appointments returned", async () => {
    api.get.mockResolvedValueOnce([]);
    mount();
    await waitFor(() => expect(screen.getByText("No visit history found.")).toBeInTheDocument());
});

test("shows error message when API call fails", async () => {
    api.get.mockRejectedValueOnce(new Error("Server error"));
    mount();
    await waitFor(() => expect(screen.getByText("Server error")).toBeInTheDocument());
});

// ── History banner (AI patient history summary) ───────────────────────────────

test("shows AI history banner when patientHistorySummary is provided", async () => {
    api.get.mockResolvedValueOnce([]);
    mount({ patientHistorySummary: "Patient has had 2 prior visits for hypertension." });
    await waitFor(() =>
        expect(screen.getByText("Patient has had 2 prior visits for hypertension.")).toBeInTheDocument()
    );
    expect(screen.getByText("AI — Patient history summary")).toBeInTheDocument();
});

test("does not show AI history banner when patientHistorySummary is empty", async () => {
    api.get.mockResolvedValueOnce([]);
    mount({ patientHistorySummary: "" });
    await waitFor(() => expect(screen.queryByText("AI — Patient history summary")).not.toBeInTheDocument());
});

test("does not show AI history banner when patientHistorySummary is not passed", async () => {
    api.get.mockResolvedValueOnce([]);
    mount();
    await waitFor(() => expect(screen.queryByText("AI — Patient history summary")).not.toBeInTheDocument());
});

// ── Visit cards ───────────────────────────────────────────────────────────────

test("renders a card for each appointment", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)             // history fetch
        .mockResolvedValue({ discharge_summary: null }); // discharge fetches
    mount();
    await waitFor(() => expect(screen.getAllByText(/01 Nov 2026/)).toHaveLength(3));
});

test("shows Completed / Ongoing / Cancelled status badges", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: null });
    mount();
    await waitFor(() => {
        expect(screen.getByText("Completed")).toBeInTheDocument();
        expect(screen.getByText("Ongoing")).toBeInTheDocument();
        expect(screen.getByText("Cancelled")).toBeInTheDocument();
    });
});

// ── Discharge summary lazy-fetch ──────────────────────────────────────────────

test("fetches discharge summary only for completed appointments", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: DISCHARGE });
    mount();
    await waitFor(() =>
        // Only appt-1 is "completed" — should trigger exactly one discharge fetch
        expect(api.get).toHaveBeenCalledWith(
            "/api/appointments/appt-1/discharge-summary",
            TOKEN
        )
    );
    expect(api.get).not.toHaveBeenCalledWith(
        "/api/appointments/appt-2/discharge-summary",
        TOKEN
    );
});

test("shows patient complaint summary from discharge source_snapshot", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: DISCHARGE });
    mount();
    await waitFor(() =>
        expect(screen.getByText(/3-day sore throat, 6\/10 severity/)).toBeInTheDocument()
    );
});

test("shows prescription line from discharge source_snapshot", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: DISCHARGE });
    mount();
    await waitFor(() =>
        expect(screen.getByText(/Amoxicillin 500mg/)).toBeInTheDocument()
    );
    expect(screen.getByText(/Paracetamol 1g/)).toBeInTheDocument();
});

test("shows 'Summary not yet available' for completed appointment without discharge", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: null });
    mount();
    await waitFor(() =>
        expect(screen.getByText("Summary not yet available")).toBeInTheDocument()
    );
});

test("silently skips when discharge fetch throws", async () => {
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockRejectedValue(new Error("Network error"));
    mount();
    // Should still render the list; the error is swallowed
    await waitFor(() => expect(screen.getAllByText(/01 Nov 2026/)).toHaveLength(3));
    expect(screen.queryByText("Network error")).not.toBeInTheDocument();
});

test("does not show complaint or prescription label when discharge has empty snapshot", async () => {
    const emptyDischarge = { summary: "Brief summary.", source_snapshot: { prescription_items: [] } };
    api.get
        .mockResolvedValueOnce(APPOINTMENTS)
        .mockResolvedValue({ discharge_summary: emptyDischarge });
    mount();
    await waitFor(() =>
        // No complaint line because patient_complaint_summary is undefined/empty
        expect(screen.queryByText(/Complaint:/)).not.toBeInTheDocument()
    );
    expect(screen.queryByText(/Prescribed:/)).not.toBeInTheDocument();
});

// ── Doctor filter ─────────────────────────────────────────────────────────────

test("passes doctor_id query param when doctorProfileId is provided", async () => {
    api.get.mockResolvedValueOnce([]);
    mount({ doctorProfileId: "doc-abc" });
    await waitFor(() =>
        expect(api.get).toHaveBeenCalledWith(
            `/api/patients/${PATIENT}/appointments?doctor_id=doc-abc`,
            TOKEN
        )
    );
});

test("omits doctor_id param when doctorProfileId is not provided", async () => {
    api.get.mockResolvedValueOnce([]);
    mount({ doctorProfileId: undefined });
    await waitFor(() =>
        expect(api.get).toHaveBeenCalledWith(
            `/api/patients/${PATIENT}/appointments`,
            TOKEN
        )
    );
});

// ── Close button ──────────────────────────────────────────────────────────────

test("calls onClose when × button is clicked", async () => {
    api.get.mockResolvedValueOnce([]);
    const onClose = vi.fn();
    const { getByRole } = mount({ onClose });
    await waitFor(() => expect(screen.queryByText("Loading history…")).not.toBeInTheDocument());
    getByRole("button").click();
    expect(onClose).toHaveBeenCalledOnce();
});
