// The case page must not claim "No AI report linked" while the linked report is
// still loading (it used to flash for ~1 s on every open).
import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen } from "@testing-library/react";
import { Routes, Route } from "react-router-dom";
import { renderWithProviders } from "../test-utils";
import CaseDiagnosis from "../pages/CaseDiagnosis";

vi.mock("../utils/api", () => ({ api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock("../utils/socket", () => ({ connectSocket: () => ({ on: vi.fn(), off: vi.fn(), emit: vi.fn() }) }));
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import { api } from "../utils/api";

const appointment = (report_id) => ({
  _id: "appt-1",
  status: "confirmed",
  report_id,
  patient_id: { _id: "pat-1", name: "Sara Ahmed" },
  requested_slot: { date: "2027-01-04", start_time: "09:00", end_time: "09:30" },
  queries: [],
});

// Every request resolves with an empty answer except the report, which the test controls
function mockApi(appt, reportResponse) {
  api.get.mockImplementation((url) => {
    if (url.startsWith("/api/reports/")) return reportResponse();
    if (url === "/api/appointments/appt-1") return Promise.resolve(appt);
    if (url.endsWith("/prescription")) return Promise.reject(new Error("none"));
    return Promise.resolve([]);
  });
  api.patch.mockResolvedValue({});
}

function openCase(appt) {
  return renderWithProviders(
    <Routes><Route path="/cases/:appointmentId" element={<CaseDiagnosis />} /></Routes>,
    {
      route: "/cases/appt-1",
      routerState: { appointment: appt },
      initialState: { auth: { token: "t", user: { _id: "u1", role: "doctor", name: "Dr B" } } },
    },
  );
}

beforeEach(() => vi.clearAllMocks());

describe("case page — linked AI report", () => {
  test("shows a loading placeholder, not 'No AI report linked', while the report loads", async () => {
    const appt = appointment("rep-1");
    mockApi(appt, () => new Promise(() => {})); // never resolves
    openCase(appt);
    expect(await screen.findByRole("status", { name: "Loading AI report" })).toBeInTheDocument();
    expect(screen.queryByText(/No AI report linked/)).not.toBeInTheDocument();
  });

  test("says the report couldn't be loaded when the request fails", async () => {
    const appt = appointment("rep-1");
    mockApi(appt, () => Promise.reject(new Error("500")));
    openCase(appt);
    expect(await screen.findByText(/couldn't be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/No AI report linked/)).not.toBeInTheDocument();
  });

  test("says 'No AI report linked' only when the appointment has no report", async () => {
    const appt = appointment(null);
    mockApi(appt, () => Promise.reject(new Error("should not be called")));
    openCase(appt);
    expect(await screen.findByText(/No AI report linked/)).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/api\/reports\//), expect.anything());
  });
});
