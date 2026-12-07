import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { DEFAULT_ACCESS } from "@/lib/assistant/access";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/client")>()), apiFetch }));

import { AccessPanel } from "../AccessPanel";

const options = (label: string) => Array.from((screen.getByLabelText(label) as HTMLSelectElement).options).map((option) => option.textContent);

beforeEach(() => {
  apiFetch.mockReset().mockImplementation(async (_path: string, init?: { method?: string; body?: { area: string; level: string } }) => ({
    data: init?.method === "PATCH" ? { ...DEFAULT_ACCESS, [init.body!.area]: init.body!.level } : DEFAULT_ACCESS,
  }));
});

describe("AccessPanel", () => {
  it("offers one menu per area, with changes only where Arthur can make them", async () => {
    renderWithProviders(<AccessPanel />);
    await screen.findByLabelText("My schedule");
    expect(options("My schedule")).toEqual(["Off", "Read", "Read and propose changes"]);
    expect(options("Email results")).toEqual(["Off", "Read", "Read and propose changes"]);
    expect(options("About me")).toEqual(["Off", "Read", "Read and propose changes"]);
    for (const label of ["Tracked people", "Knowledge"]) expect(options(label)).toEqual(["Off", "Read"]);
  });

  it("states what is never shared", async () => {
    renderWithProviders(<AccessPanel />);
    expect(await screen.findByText(/employers, applications and posts: never shared, except that interview calls/i)).toBeInTheDocument();
  });

  it("saves the one area that was changed and shows the new level", async () => {
    renderWithProviders(<AccessPanel />);
    fireEvent.change(await screen.findByLabelText("My schedule"), { target: { value: "read" } });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/arthur/access", { method: "PATCH", body: { area: "schedule", level: "read" } }));
    await waitFor(() => expect(screen.getByLabelText("My schedule")).toHaveValue("read"));
  });

  it("offers a retry rather than guessing when the choices cannot be loaded", async () => {
    apiFetch.mockReset().mockRejectedValue(new Error("down"));
    renderWithProviders(<AccessPanel />);
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
