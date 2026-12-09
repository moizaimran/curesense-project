// Tests for DashboardLayout — the route guard protecting all doctor pages.
// This is where the actual auth check lives: no token or wrong role → /login.
import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../features/auth/authSlice";
import notificationReducer from "../features/notifications/notificationSlice";
import DashboardLayout from "../layouts/DashboardLayout";

vi.mock("../components/Sidebar", () => ({ default: () => <nav data-testid="sidebar" /> }));
vi.mock("../components/Navbar/Navbar", () => ({ default: () => <header data-testid="navbar" /> }));
vi.mock("../components/common/BackLink", () => ({ default: () => null }));

function makeStore(authOverrides = {}) {
  return configureStore({
    reducer: { auth: authReducer, notifications: notificationReducer },
    preloadedState: {
      auth: { token: null, user: null, loading: false, error: null, ...authOverrides },
    },
  });
}

function mount(authOverrides = {}, initialPath = "/") {
  render(
    <Provider store={makeStore(authOverrides)}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={<div data-testid="login-page" />} />
          <Route path="/" element={<DashboardLayout />}>
            <Route index element={<div data-testid="doctor-dashboard" />} />
            <Route path="patients" element={<div data-testid="patients-page" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

const verifiedDoctor = {
  token: "tok",
  user: { id: "d1", role: "doctor", doctor_profile: { status: "verified" } },
};

describe("DashboardLayout — unauthenticated", () => {
  test("no token redirects to /login", () => {
    mount({ token: null, user: null });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
    expect(screen.queryByTestId("doctor-dashboard")).not.toBeInTheDocument();
  });

  test("token with no user redirects to /login", () => {
    mount({ token: "tok", user: null });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
  });
});

describe("DashboardLayout — wrong role", () => {
  test("admin account cannot access doctor pages", () => {
    mount({ token: "tok", user: { id: "a1", role: "admin" } });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
    expect(screen.queryByTestId("doctor-dashboard")).not.toBeInTheDocument();
  });

  test("patient account cannot access doctor pages", () => {
    mount({ token: "tok", user: { id: "p1", role: "patient" } });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
  });
});

describe("DashboardLayout — doctor approval status", () => {
  test("pending doctor sees the awaiting verification screen, not the dashboard", () => {
    mount({ token: "tok", user: { id: "d2", role: "doctor", doctor_profile: { status: "pending" } } });
    expect(screen.getByText(/awaiting verification/i)).toBeInTheDocument();
    expect(screen.queryByTestId("doctor-dashboard")).not.toBeInTheDocument();
    expect(screen.queryByTestId("login-page")).not.toBeInTheDocument();
  });

  test("rejected doctor sees the rejection screen, not the dashboard", () => {
    mount({ token: "tok", user: { id: "d3", role: "doctor", doctor_profile: { status: "rejected" } } });
    expect(screen.getByText(/not approved/i)).toBeInTheDocument();
    expect(screen.queryByTestId("doctor-dashboard")).not.toBeInTheDocument();
  });

  test("verified doctor sees the dashboard content", () => {
    mount(verifiedDoctor);
    expect(screen.getByTestId("doctor-dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
    expect(screen.getByTestId("navbar")).toBeInTheDocument();
    expect(screen.queryByTestId("login-page")).not.toBeInTheDocument();
  });

  test("verified doctor can reach a child route", () => {
    mount(verifiedDoctor, "/patients");
    expect(screen.getByTestId("patients-page")).toBeInTheDocument();
  });
});
