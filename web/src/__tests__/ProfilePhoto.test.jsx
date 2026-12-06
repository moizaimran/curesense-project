import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test-utils";

vi.mock("../utils/api", () => ({ api: { put: vi.fn(), del: vi.fn() } }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import { api } from "../utils/api";
import toast from "react-hot-toast";
import ProfilePhoto from "../components/Profile/ProfilePhoto";
import authReducer, { userUpdated } from "../features/auth/authSlice";

const state = { auth: { token: "t", user: { name: "Dr. Sara Ahmed", role: "doctor", doctor_profile: { id: "d1", specialty: "GP" } } } };

beforeEach(() => vi.clearAllMocks());

function png(bytes = 10) {
    return new File([new Uint8Array(bytes)], "me.png", { type: "image/png" });
}

describe("ProfilePhoto", () => {
    test("shows initials when there is no photo", () => {
        renderWithProviders(<ProfilePhoto url="" name="Dr. Sara Ahmed" token="t" />, { initialState: state });
        expect(screen.getByText("S")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Add profile photo" })).toBeInTheDocument();
    });

    test("uploads a chosen image and updates the page + navbar user", async () => {
        api.put.mockResolvedValue({ photo_url: "https://cdn/me.png" });
        const onChange = vi.fn();
        const { store } = renderWithProviders(<ProfilePhoto url="" name="Sara" token="t" onChange={onChange} />, { initialState: state });

        fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [png()] } });
        await waitFor(() => expect(onChange).toHaveBeenCalledWith("https://cdn/me.png"));
        expect(api.put).toHaveBeenCalledWith("/api/auth/me/photo", { image_base64: expect.any(String) }, "t");
        expect(store.getState().auth.user.doctor_profile).toMatchObject({ id: "d1", photo_url: "https://cdn/me.png" });
        expect(toast.success).toHaveBeenCalledWith("Profile photo updated");
    });

    test("rejects wrong types and big files before uploading", async () => {
        renderWithProviders(<ProfilePhoto url="" name="Sara" token="t" />, { initialState: state });
        fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
        expect(toast.error).toHaveBeenCalledWith("Please choose a JPG, PNG or WebP image");
        fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [png(3 * 1024 * 1024 + 1)] } });
        expect(toast.error).toHaveBeenCalledWith("Photo must be under 3 MB");
        expect(api.put).not.toHaveBeenCalled();
    });

    test("remove photo", async () => {
        const user = userEvent.setup();
        api.del.mockResolvedValue({ photo_url: "" });
        const onChange = vi.fn();
        renderWithProviders(<ProfilePhoto url="https://cdn/me.png" name="Sara" token="t" onChange={onChange} />, { initialState: state });
        expect(screen.getByRole("img", { name: "Photo of Sara" })).toHaveAttribute("src", "https://cdn/me.png");
        await user.click(screen.getByRole("button", { name: /remove photo/i }));
        expect(api.del).toHaveBeenCalledWith("/api/auth/me/photo", "t");
        expect(onChange).toHaveBeenCalledWith("");
    });

    test("userUpdated merges into the stored user", () => {
        const next = authReducer(state.auth, userUpdated({ doctor_profile: { photo_url: "u" } }));
        expect(next.user.doctor_profile).toEqual({ id: "d1", specialty: "GP", photo_url: "u" });
        expect(next.user.name).toBe("Dr. Sara Ahmed");
    });
});
