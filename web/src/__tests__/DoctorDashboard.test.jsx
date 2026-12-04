import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test-utils";

// Charts load their own data; they are not under test here.
vi.mock("../components/Dashboard/PatientsTreatedChart", () => ({ default: () => null }));
vi.mock("../components/Dashboard/CaseOverview", () => ({ default: () => null }));
vi.mock("../utils/api", () => ({ api: { get: vi.fn() } }));
import { api } from "../utils/api";
import Dashboard from "../pages/Dashboard";

const slot = { date: "2026-11-22T00:00:00Z", start_time: "09:30", end_time: "10:00" };
const completed = [
  { _id: "c1", status: "completed", requested_slot: slot, patient_id: { _id: "p1", name: "Moiza Imran", gender: "female", dob: "2002-01-01" } },
  { _id: "c2", status: "completed", requested_slot: slot, patient_id: { _id: "p2", name: "Hassan Raheem", gender: "male", dob: "2005-01-01" } },
];

function mockApi() {
  api.get.mockImplementation((url) => {
    if (url.includes("dashboard-summary")) return Promise.resolve({ total_patients: 2, completed: 2 });
    if (url.includes("status=completed")) return Promise.resolve(completed);
    if (url.includes("status=confirmed")) return Promise.resolve([]);
    return Promise.resolve([...completed]);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  mockApi();
});

const state = { auth: { token: "t", user: { role: "doctor", doctor_profile: { id: "d1", status: "verified" } } } };

describe("Doctor dashboard — KPI cards open their list", () => {
  test("REGRESSION: clicking Completed Cases lists the completed appointments", async () => {
    renderWithProviders(<Dashboard />, { initialState: state });
    const card = await screen.findByRole("button", { name: /Completed Cases/i });
    await userEvent.click(card);

    // Full list replaces the overview: both completed patients are listed.
    const table = await screen.findByRole("table");
    expect(await within(table).findByText("Moiza Imran")).toBeInTheDocument();
    expect(within(table).getByText("Hassan Raheem")).toBeInTheDocument();
    expect(screen.queryByText("No completed appointments yet.")).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/api/appointments/doctor?status=completed", "t");
  });
});
