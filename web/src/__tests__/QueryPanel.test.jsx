import { describe, test, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test-utils";
import QueryPanel from "../components/CaseDiagnosis/QueryPanel";

vi.mock("../utils/api", () => ({
  api: { post: vi.fn(), patch: vi.fn().mockResolvedValue({}) },
}));
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));

import { api } from "../utils/api";

const APPT_ID = "appt-123";
const TOKEN   = "fake-jwt";

const existingMessages = [
  { _id: "m1", sender: "patient", message: "I have a question",        created_at: "2026-08-01T10:00:00Z", read: false },
  { _id: "m2", sender: "doctor",  message: "Please bring your records", created_at: "2026-08-01T10:05:00Z", read: true  },
];

function mountPanel(queries = []) {
  return renderWithProviders(
    <QueryPanel
      appointmentId={APPT_ID}
      queries={queries}
      token={TOKEN}
      onClose={vi.fn()}
      onUnreadCleared={vi.fn()}
    />
  );
}

beforeEach(() => vi.clearAllMocks());

describe("QueryPanel — message list", () => {
  test("renders existing messages", () => {
    mountPanel(existingMessages);
    expect(screen.getByText("I have a question")).toBeInTheDocument();
    expect(screen.getByText("Please bring your records")).toBeInTheDocument();
  });

  test("empty state shows placeholder text", () => {
    mountPanel([]);
    expect(screen.getByText(/no messages yet/i)).toBeInTheDocument();
  });

  test("calls markQueriesRead (PATCH) when the panel opens", () => {
    mountPanel(existingMessages);
    expect(api.patch).toHaveBeenCalledWith(
      `/api/appointments/${APPT_ID}/queries/read`,
      {},
      TOKEN
    );
  });
});

describe("QueryPanel — sending a message", () => {
  test("typing and sending a message appends it to the list", async () => {
    const user = userEvent.setup();
    const newMsg = { _id: "m3", sender: "doctor", message: "See you at 9 AM", created_at: "2026-08-02T09:00:00Z", read: false };
    api.post.mockResolvedValueOnce({ query: newMsg });

    mountPanel(existingMessages);

    const textarea = screen.getByPlaceholderText(/write your query/i);
    await user.type(textarea, "See you at 9 AM");
    // buttons[0] = close X, buttons[1] = send; both have only icon children (no text)
    await user.click(screen.getAllByRole("button")[1]);

    await waitFor(() => {
      expect(screen.getByText("See you at 9 AM")).toBeInTheDocument();
    });

    expect(api.post).toHaveBeenCalledWith(
      `/api/appointments/${APPT_ID}/queries`,
      { message: "See you at 9 AM", client_id: expect.stringMatching(/^[0-9a-f-]{36}$/) },
      TOKEN
    );
  });

  test("Send button is disabled when textarea is empty", () => {
    mountPanel([]);
    // buttons[0] = close X, buttons[1] = send
    const sendButton = screen.getAllByRole("button")[1];
    expect(sendButton).toBeDisabled();
  });

  test("Enter without Shift submits the message", async () => {
    const user = userEvent.setup();
    const newMsg = { _id: "m4", sender: "doctor", message: "Hello", created_at: "", read: false };
    api.post.mockResolvedValueOnce({ query: newMsg });

    mountPanel([]);
    const textarea = screen.getByPlaceholderText(/write your query/i);
    await user.type(textarea, "Hello{Enter}");

    await waitFor(() => expect(api.post).toHaveBeenCalled());
  });
});

describe("QueryPanel — attachments", () => {
  test("a shared scan shows its image and AI impression; a revoked share shows a note instead", () => {
    mountPanel([
      { _id: "s1", sender: "patient", kind: "shared_scan", message: "From last week", created_at: "2026-08-02T09:00:00Z",
        image_upload_id: "img1", attachment_url: "https://bucket.s3.amazonaws.com/scans/x.jpg?X-Amz-Signature=a",
        attachment_status: "analyzed", ai_analysis: { impression: "Normal chest", flagged_abnormal: false } },
      { _id: "s2", sender: "patient", kind: "shared_scan", message: "", created_at: "2026-08-02T10:00:00Z",
        image_upload_id: "img2", attachment_url: null, revoked_at: "2026-08-03T10:00:00Z" },
    ]);
    expect(screen.getAllByText(/Shared scan/i)).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Attachment" })).toHaveAttribute("src", expect.stringContaining("X-Amz-Signature"));
    expect(screen.getByText(/Normal chest/)).toBeInTheDocument();
    expect(screen.getByText(/stopped sharing this scan/i)).toBeInTheDocument();
  });
});

describe("QueryPanel — close button", () => {
  test("close button calls onClose", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <QueryPanel appointmentId={APPT_ID} queries={[]} token={TOKEN}
        onClose={onClose} onUnreadCleared={vi.fn()} />
    );
    // Header X button is the first button in the panel; send button is second
    await user.click(screen.getAllByRole("button")[0]);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("QueryPanel — read-only (closed case)", () => {
  function mountReadOnly(queries) {
    return renderWithProviders(
      <QueryPanel appointmentId={APPT_ID} queries={queries} token={TOKEN} onClose={vi.fn()} readOnly />
    );
  }

  test("shows the conversation history without a composer", () => {
    mountReadOnly(existingMessages);
    expect(screen.getByText("I have a question")).toBeInTheDocument();
    expect(screen.getByText("Please bring your records")).toBeInTheDocument();
    expect(screen.getByText("Conversation history — this case is closed")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/write your query/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send query" })).not.toBeInTheDocument();
    expect(screen.getByText(/new messages can't be sent/i)).toBeInTheDocument();
  });

  test("never sends anything", () => {
    mountReadOnly(existingMessages);
    expect(api.post).not.toHaveBeenCalled();
  });
});
