import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/client")>()), apiFetch }));

import { FollowUpList } from "../FollowUpList";

const row = (id: string, status: string, extra: object = {}) => ({ id, question: `Question ${id}`, status, ask_after: "2026-06-20", asked_at: null, entry: null, ...extra });

beforeEach(() => {
  apiFetch.mockReset();
});

describe("FollowUpList", () => {
  it("separates what is waiting from what is done, and dismisses", async () => {
    apiFetch.mockImplementation(async (path: string) => (path === "/api/about/followups" ? { data: [row("1", "waiting", { entry: { title: "Interview" } }), row("2", "asked", { asked_at: "2026-06-01T10:00:00Z" })] } : { data: {} }));
    renderWithProviders(<FollowUpList />);
    expect(await screen.findByText("Question 1")).toBeInTheDocument();
    expect(screen.getByText(/Interview/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Earlier" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Dismiss/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss: Question 1" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/about/followups/1", { method: "PATCH", body: { status: "dismissed" } }));
  });

  it("explains how one comes about when there are none, and offers a retry", async () => {
    apiFetch.mockResolvedValue({ data: [] });
    const view = renderWithProviders(<FollowUpList />);
    expect(await screen.findByText("Nothing to follow up, sir.")).toBeInTheDocument();
    view.unmount();
    apiFetch.mockReset();
    apiFetch.mockRejectedValue(new Error("down"));
    renderWithProviders(<FollowUpList />);
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
