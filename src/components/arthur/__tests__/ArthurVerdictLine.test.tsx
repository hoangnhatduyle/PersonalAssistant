import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/client")>()), apiFetch }));

import { ArthurVerdictLine } from "../ArthurVerdictLine";

const verdict = (key: string, text: string) => ({ key, text, action: { label: "Plan it", href: "/calendar" } });
const access = (schedule: string) => ({ data: { schedule, about: "off", email: "off", people: "off", knowledge: "off" } });

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue(access("propose"));
  window.localStorage.clear();
});

describe("ArthurVerdictLine", () => {
  it("shows the first verdict with its action, and how many more wait", async () => {
    renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:1", "Essay has no plan."), verdict("b:1", "Quiz is quiet.")]} />);
    expect(await screen.findByText(/Essay has no plan/)).toBeInTheDocument();
    expect(screen.getByText("+1 more")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan it" })).toHaveAttribute("href", "/calendar");
  });

  it("moves to the next verdict when one is waved off, and keeps it off", async () => {
    const view = renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:1", "Essay has no plan."), verdict("b:1", "Quiz is quiet.")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(await screen.findByText(/Quiz is quiet/)).toBeInTheDocument();
    view.unmount();
    renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:1", "Essay has no plan."), verdict("b:1", "Quiz is quiet.")]} />);
    expect(await screen.findByText(/Quiz is quiet/)).toBeInTheDocument();
  });

  it("shows a verdict again once its key changes because things got worse", async () => {
    renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:1", "Essay has no plan.")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/Essay has no plan/)).not.toBeInTheDocument();
    renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:2", "Essay is due tomorrow.")]} />);
    expect(await screen.findByText(/Essay is due tomorrow/)).toBeInTheDocument();
  });

  it("says nothing when there is nothing to say", async () => {
    const { container } = renderWithProviders(<ArthurVerdictLine verdicts={[]} />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it("says nothing when he may not read the schedule", async () => {
    apiFetch.mockResolvedValue(access("off"));
    renderWithProviders(<ArthurVerdictLine verdicts={[verdict("a:1", "Essay has no plan.")]} />);
    await vi.waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(screen.queryByText(/Essay has no plan/)).not.toBeInTheDocument();
  });
});
