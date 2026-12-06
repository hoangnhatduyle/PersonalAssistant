import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/client")>()), apiFetch }));

import { ActivityList } from "../ActivityList";

const row = (id: number, kind = "change") => ({ id: String(id), kind, summary: `Line ${id}`, created_at: new Date(Date.now() - 3_600_000).toISOString(), undoable: false, undone: false });
const page = (rows: unknown[], total: number, backupVoiceAt: string | null = null) => ({ data: { rows, total, backupVoiceAt } });

beforeEach(() => {
  apiFetch.mockReset();
});

describe("ActivityList", () => {
  it("lists what he did, newest first, with its kind and when", async () => {
    apiFetch.mockResolvedValue(page([row(1), row(2, "call")], 2));
    renderWithProviders(<ActivityList />);
    expect(await screen.findByText("Line 1")).toBeInTheDocument();
    expect(screen.getByText("Change")).toBeInTheDocument();
    expect(screen.getByText("Call")).toBeInTheDocument();
    expect(screen.getAllByText("1h ago")).toHaveLength(2);
    expect(screen.queryByText(/backup voice recently/i)).not.toBeInTheDocument();
  });

  it("says when the backup voice stood in lately", async () => {
    apiFetch.mockResolvedValue(page([row(1)], 1, new Date(Date.now() - 7_200_000).toISOString()));
    renderWithProviders(<ActivityList />);
    expect(await screen.findByText(/used my backup voice recently, sir/i)).toBeInTheDocument();
  });

  it("pages through a long list", async () => {
    apiFetch.mockImplementation(async (path: string) => page([row(path.includes("page=2") ? 21 : 1)], 21));
    renderWithProviders(<ActivityList />);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByText("Line 21")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenLastCalledWith("/api/arthur/activity?page=2");
  });

  it("explains an empty list, and offers a retry when it cannot load", async () => {
    apiFetch.mockResolvedValue(page([], 0));
    const view = renderWithProviders(<ActivityList />);
    expect(await screen.findByText("Nothing yet, sir.")).toBeInTheDocument();
    view.unmount();
    apiFetch.mockReset().mockRejectedValue(new Error("down"));
    renderWithProviders(<ActivityList />);
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("offers Undo only on a booking that can still be taken back, and says when one was", async () => {
    apiFetch.mockImplementation(async (path: string) => (path.endsWith("/undo") ? { data: { removed: 2 } } : page([{ ...row(1), undoable: true }, { ...row(2), undone: true }, row(3)], 3)));
    renderWithProviders(<ActivityList />);
    expect(await screen.findByText("Line 1")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Undo:/ })).toHaveLength(1);
    expect(screen.getByText("Undone")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo: Line 1" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/arthur/activity/1/undo", { method: "POST" }));
  });
});
