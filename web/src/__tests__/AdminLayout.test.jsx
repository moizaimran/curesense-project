// Tests for AdminLayout — the route guard protecting all admin pages.
// A doctor or patient hitting /admin must be redirected to /login.
import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../features/auth/authSlice";
import notificationReducer from "../features/notifications/notificationSlice";
import AdminLayout from "../layouts/AdminLayout";

vi.mock("../components/admin/Sidebar/AdminSidebar", () => ({ default: () => <nav data-testid="admin-sidebar" /> }));
vi.mock("../components/admin/NavBar/AdminNavbar", () => ({ default: () => <header data-testid="admin-navbar" /> }));
vi.mock("../components/common/BackLink", () => ({ default: () => null }));

function makeStore(authOverrides = {}) {
  return configureStore({
    reducer: { auth: authReducer, notifications: notificationReducer },
    preloadedState: {
      auth: { token: null, user: null, loading: false, error: null, ...authOverrides },
    },
  });
}

function mount(authOverrides = {}, initialPath = "/admin") {
  render(
    <Provider store={makeStore(authOverrides)}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={<div data-testid="login-page" />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<div data-testid="admin-dashboard" />} />
            <Route path="doctors" element={<div data-testid="doctors-page" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

const admin = { token: "tok", user: { id: "a1", role: "admin" } };

describe("AdminLayout — unauthenticated", () => {
  test("no token redirects to /login", () => {
    mount({ token: null, user: null });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-dashboard")).not.toBeInTheDocument();
  });
});

describe("AdminLayout — wrong role", () => {
  test("verified doctor cannot access admin pages", () => {
    mount({ token: "tok", user: { id: "d1", role: "doctor", doctor_profile: { status: "verified" } } });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-dashboard")).not.toBeInTheDocument();
  });

  test("patient account cannot access admin pages", () => {
    mount({ token: "tok", user: { id: "p1", role: "patient" } });
    expect(screen.getByTestId("login-page")).toBeInTheDocument();
  });
});

describe("AdminLayout — authenticated admin", () => {
  test("admin sees the dashboard content", () => {
    mount(admin);
    expect(screen.getByTestId("admin-dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("admin-sidebar")).toBeInTheDocument();
    expect(screen.getByTestId("admin-navbar")).toBeInTheDocument();
    expect(screen.queryByTestId("login-page")).not.toBeInTheDocument();
  });

  test("admin can reach a child route", () => {
    mount(admin, "/admin/doctors");
    expect(screen.getByTestId("doctors-page")).toBeInTheDocument();
  });
});
