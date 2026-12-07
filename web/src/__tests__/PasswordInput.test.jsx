import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PasswordInput from "../components/auth/PasswordInput";

describe("PasswordInput", () => {
  test("renders with default label 'Password'", () => {
    render(<PasswordInput value="" onChange={() => {}} />);
    expect(screen.getByText("Password")).toBeInTheDocument();
  });

  test("renders with custom label", () => {
    render(<PasswordInput label="Confirm Password" value="" onChange={() => {}} />);
    expect(screen.getByText("Confirm Password")).toBeInTheDocument();
  });

  test("input type is 'password' by default (password hidden)", () => {
    render(<PasswordInput value="" onChange={() => {}} />);
    expect(screen.getByPlaceholderText("Enter your password")).toHaveAttribute("type", "password");
  });

  test("toggle button initially shows 'Show'", () => {
    render(<PasswordInput value="" onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Show password" })).toBeInTheDocument();
  });

  // ── Regression: password toggle must flip type correctly ──────────────────
  test("clicking Show changes input type to 'text' and button to 'Hide'", async () => {
    const user = userEvent.setup();
    render(<PasswordInput value="" onChange={() => {}} />);

    const toggle = screen.getByRole("button", { name: "Show password" });
    await user.click(toggle);

    expect(screen.getByPlaceholderText("Enter your password")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
  });

  test("clicking Hide returns input type to 'password'", async () => {
    const user = userEvent.setup();
    render(<PasswordInput value="" onChange={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Show password" }));
    await user.click(screen.getByRole("button", { name: "Hide password" }));

    expect(screen.getByPlaceholderText("Enter your password")).toHaveAttribute("type", "password");
  });

  test("calls onChange when the user types", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PasswordInput value="" onChange={onChange} />);
    await user.type(screen.getByPlaceholderText("Enter your password"), "x");
    expect(onChange).toHaveBeenCalled();
  });

  // ── Accessibility: the label must be linked to its input ──────────────────
  test("the label is linked to the input (screen readers, clicking the label)", async () => {
    const user = userEvent.setup();
    render(<PasswordInput value="" onChange={() => {}} />);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await user.click(screen.getByText("Password"));
    expect(input).toHaveFocus();
  });

  test("two password fields on one page each get their own label", () => {
    render(<>
      <PasswordInput label="Password" value="" onChange={() => {}} />
      <PasswordInput label="Confirm Password" placeholder="Confirm" value="" onChange={() => {}} />
    </>);
    expect(screen.getByLabelText("Password")).not.toBe(screen.getByLabelText("Confirm Password"));
  });

  test("toggle says what it does and controls the field; autocomplete is set", () => {
    render(<PasswordInput value="" onChange={() => {}} autoComplete="new-password" />);
    const input = screen.getByLabelText("Password");
    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle).toHaveAttribute("aria-controls", input.id);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(input).toHaveAttribute("autocomplete", "new-password");
  });
});
