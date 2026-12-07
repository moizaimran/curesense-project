import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import NavGreeting from "../components/common/NavGreeting";
import Avatar from "../components/common/Avatar";
import { initialOf } from "../utils/initials";
import AdminNavbar from "../components/admin/NavBar/AdminNavbar";
import { greetingFor, doctorDisplayName } from "../utils/greeting";
import { renderWithProviders } from "../test-utils";

const at = (h) => new Date(2026, 10, 21, h, 0, 0);

describe("greeting helpers", () => {
    test("greeting follows the time of day", () => {
        expect(greetingFor(at(8))).toBe("Good Morning");
        expect(greetingFor(at(12))).toBe("Good Afternoon");
        expect(greetingFor(at(17))).toBe("Good Evening");
    });

    test("never prints Dr. twice", () => {
        expect(doctorDisplayName("Dr. Sara Ahmed")).toBe("Dr. Sara Ahmed");
        expect(doctorDisplayName("dr Sara Ahmed")).toBe("Dr. Sara Ahmed");
        expect(doctorDisplayName("Hassan Raheem")).toBe("Dr. Hassan Raheem");
        expect(doctorDisplayName("")).toBe("Doctor");
    });
});

describe("NavGreeting", () => {
    test("welcomes the signed-in person by name, with today's date", () => {
        render(<NavGreeting name="Dr. Sara Ahmed" date={at(9)} />);
        expect(screen.getByText(/Welcome back,/)).toHaveTextContent("Welcome back, Dr. Sara Ahmed");
        expect(screen.getByText(/Saturday,? 21 November 2026/)).toBeInTheDocument();
    });
});

describe("AdminNavbar", () => {
    const state = (user) => ({ auth: { token: "t", user } });

    test("shows the admin's own name instead of a generic label", () => {
        renderWithProviders(<AdminNavbar />, { initialState: state({ name: "Hira Malik", role: "admin" }), route: "/admin" });
        expect(screen.getByText(/Welcome back,/)).toHaveTextContent("Welcome back, Hira Malik");
        expect(screen.getAllByText("Hira Malik").length).toBeGreaterThan(0);
        expect(screen.queryByText("System Admin")).not.toBeInTheDocument();
    });

    test("shows the admin's photo when they have one", () => {
        renderWithProviders(<AdminNavbar />, { initialState: state({ name: "Hira Malik", role: "admin", photo_url: "https://cdn/h.png" }) });
        expect(screen.getByRole("img", { name: "Photo of Hira Malik" })).toHaveAttribute("src", "https://cdn/h.png");
    });
});

describe("Avatar", () => {
    test("initial skips titles; photo when present", () => {
        expect(initialOf("Dr. Sara Ahmed")).toBe("S");
        expect(initialOf("mr ali")).toBe("A");
        expect(initialOf("")).toBe("?");
        const { rerender } = render(<Avatar name="Ali Khan" />);
        expect(screen.getByText("A")).toBeInTheDocument();
        rerender(<Avatar name="Ali Khan" url="https://cdn/a.png" />);
        expect(screen.getByRole("img", { name: "Photo of Ali Khan" })).toBeInTheDocument();
    });
});
