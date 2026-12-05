import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { AboutBrowser } from "@/components/about/AboutBrowser";
import type { AboutEntry } from "@/lib/about/types";

const navigation = vi.hoisted(() => ({ view: "" }));
const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(navigation.view ? `view=${navigation.view}` : ""),
  usePathname: () => "/library/about",
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<object>()), apiFetch: api.apiFetch }));
vi.mock("@/hooks/useUserTimezone", () => ({ useUserTimezone: () => "UTC" }));

const entry = (overrides: Partial<AboutEntry>): AboutEntry => ({
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "user",
  category: "education",
  title: "Master's student",
  details: "Back to studying.",
  status: "current",
  start_date: "2026-08-01",
  end_date: null,
  gpa: 3.7,
  use_in_assistant: true,
  source: "manual",
  deleted_at: null,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  tasks: [],
  ...overrides,
});

const entries = [
  entry({}),
  entry({ id: "22222222-2222-4222-8222-222222222222", category: "plan", title: "Find an internship", status: "planned", gpa: null }),
  entry({ id: "33333333-3333-4333-8333-333333333333", category: "work", title: "Old job", status: "past", gpa: null, source: "assistant" }),
];

describe("AboutBrowser", () => {
  beforeEach(() => {
    navigation.view = "";
    api.apiFetch.mockReset().mockImplementation(async (path: string) => {
      if (path === "/api/about") return { data: entries };
      if (path.startsWith("/api/courses")) return { data: [{ id: "c1", name: "Algorithms", code: "CS 6000", term: "Fall 2026", grade: "A-" }], meta: {} };
      if (path.startsWith("/api/tasks")) return { data: [], meta: {} };
      return { data: entries[0] };
    });
  });

  it("shows what is current, with its GPA and the user's courses and grades", async () => {
    renderWithProviders(<AboutBrowser />);
    expect(await screen.findByRole("heading", { name: "Master's student" })).toBeInTheDocument();
    expect(screen.getByText("GPA 3.70")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Algorithms/ })).toHaveAttribute("href", "/courses/c1");
    expect(screen.getByText("A-")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Old job" })).not.toBeInTheDocument();
  });

  it.each([
    ["misc", "Find an internship"],
    ["past", "Old job"],
  ])("shows the %s view from the address", async (view, title) => {
    navigation.view = view;
    renderWithProviders(<AboutBrowser />);
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Master's student" })).not.toBeInTheDocument();
  });

  it("counts what is always sent to Arthur, on every view", async () => {
    navigation.view = "past";
    renderWithProviders(<AboutBrowser />);
    const bar = await screen.findByRole("progressbar", { name: /Always sent to Arthur: [\d,]+ of 4,000 characters/ });
    expect(bar).toBeInTheDocument();
    expect(screen.queryByText(/Over the limit/)).not.toBeInTheDocument();
  });

  it("names what no longer fits", async () => {
    const big = Array.from({ length: 8 }, (_, index) => entry({ id: `${index}`, title: `Long ${index}`, details: "x".repeat(1000), gpa: null }));
    api.apiFetch.mockImplementation(async (path: string) => (path === "/api/about" ? { data: big } : { data: [], meta: {} }));
    renderWithProviders(<AboutBrowser />);
    expect(await screen.findByText(/Over the limit/)).toBeInTheDocument();
    expect(screen.getByText(/^Title only: .*Long 7/)).toBeInTheDocument();
  });

  it("offers Miscellaneous in place of Plans, and adds there as something current", async () => {
    navigation.view = "misc";
    renderWithProviders(<AboutBrowser />);
    const views = await screen.findByRole("navigation", { name: "About me views" });
    expect(within(views).getAllByRole("link").map((link) => link.textContent)).toEqual(["Now", "Miscellaneous", "Past"]);

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Category")).toHaveValue("plan");
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Car service in spring" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.apiFetch).toHaveBeenCalledWith("/api/about", { method: "POST", body: expect.objectContaining({ category: "plan", status: "current" }) }),
    );
  });

  it("marks what Arthur added", async () => {
    navigation.view = "past";
    renderWithProviders(<AboutBrowser />);
    expect(await screen.findByText("Added by Arthur")).toBeInTheDocument();
  });

  it("switches an entry off for Arthur", async () => {
    renderWithProviders(<AboutBrowser />);
    fireEvent.click(await screen.findByRole("switch", { name: "Arthur can use this" }));
    await waitFor(() =>
      expect(api.apiFetch).toHaveBeenCalledWith(`/api/about/${entries[0].id}`, { method: "PATCH", body: { use_in_assistant: false } }),
    );
  });

  it("adds an entry, refusing one without a title", async () => {
    renderWithProviders(<AboutBrowser />);
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Give it a title")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "  Research assistant " } });
    fireEvent.change(within(dialog).getByLabelText("Category"), { target: { value: "work" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.apiFetch).toHaveBeenCalledWith("/api/about", {
        method: "POST",
        body: expect.objectContaining({ title: "Research assistant", category: "work", status: "current", gpa: null }),
      }),
    );
  });

  it("asks before deleting", async () => {
    renderWithProviders(<AboutBrowser />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Master's student" }));
    expect(api.apiFetch).not.toHaveBeenCalledWith(`/api/about/${entries[0].id}`, { method: "DELETE" });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.apiFetch).toHaveBeenCalledWith(`/api/about/${entries[0].id}`, { method: "DELETE" }));
  });

  it("says so when the entries cannot be loaded", async () => {
    api.apiFetch.mockRejectedValue(new Error("offline"));
    renderWithProviders(<AboutBrowser />);
    expect(await screen.findByText("Could not load About me")).toBeInTheDocument();
  });
});
