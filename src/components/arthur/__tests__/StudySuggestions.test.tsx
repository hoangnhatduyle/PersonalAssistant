import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import type { DeadlineRow } from "@/lib/api/entity-types";
import type { DayColumn } from "@/lib/calendar/build-week-events";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/client")>()), apiFetch }));

import { StudySuggestions } from "../StudySuggestions";
import { StudyGhostBlock } from "@/components/calendar/StudyGhostBlock";
import { useStudySuggestions } from "@/hooks/useStudySuggestions";

// Dates in the zone the hook reads (the profile default), by asking for them the same way.
const key = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA");
const days = Array.from({ length: 4 }, (_, offset) => ({ key: key(offset), date: key(offset), dayOfWeek: offset, label: "", isToday: offset === 0, events: [] })) as DayColumn[];
const due = new Date(Date.now() + 3 * 86_400_000);
const deadlines = [{ id: "d1", title: "Essay", due_at: due.toISOString(), status: "Not Started", person_id: null, deleted_at: null }] as DeadlineRow[];
const access = (schedule: string) => ({ data: { schedule, about: "off", email: "off", people: "off", knowledge: "off" } });

function Harness() {
  const study = useStudySuggestions({ deadlines, appointments: [], days });
  return <StudySuggestions slots={study.slots} booking={study.booking} onBook={study.book} onDismiss={study.dismiss} seedDay="2026-12-06" />;
}

let created = 0;
beforeEach(() => {
  apiFetch.mockReset();
  window.localStorage.clear();
  created = 0;
  apiFetch.mockImplementation(async (path: string) => {
    if (path === "/api/arthur/access") return access("propose");
    if (path === "/api/appointments") return { data: { id: `a${(created += 1)}` } };
    if (path === "/api/arthur/activity/bookings") return { data: { id: "act1" } };
    return { data: {} };
  });
});

describe("study suggestions", () => {
  it("books every block only when asked, notes it for Activity, and offers Undo", async () => {
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /Book all/ }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/arthur/activity/bookings", { method: "POST", body: { appointment_ids: ["a1", "a2"] } }));
    expect(apiFetch).toHaveBeenCalledWith("/api/appointments", { method: "POST", body: expect.objectContaining({ title: "Study: Essay", deadline_id: "d1", duration_minutes: 90 }) });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/arthur/activity/act1/undo", { method: "POST" }));
  });

  it("books nothing on its own", async () => {
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: /Book all/ });
    expect(apiFetch.mock.calls.some(([path]) => path === "/api/appointments")).toBe(false);
  });

  it("still shows the booking when it could not be noted for Activity, just without Undo", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/arthur/access") return access("propose");
      if (path === "/api/appointments") return { data: { id: `a${(created += 1)}` } };
      throw new Error("down");
    });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /Book all/ }));
    expect(await screen.findByText("2 sessions booked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("goes away on Not now", async () => {
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("button", { name: /Book all/ })).not.toBeInTheDocument();
  });

  it("stays quiet when he may only read the schedule", async () => {
    apiFetch.mockImplementation(async () => access("read"));
    renderWithProviders(<Harness />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Book/ })).not.toBeInTheDocument();
  });
});

describe("StudyGhostBlock", () => {
  const slot = { key: "k", deadlineId: "d1", title: "Essay", date: "2026-12-07", startMinutes: 9 * 60, durationMinutes: 90 };

  it("sits where the block would, sized by its length, and books on click", () => {
    const onBook = vi.fn();
    renderWithProviders(<StudyGhostBlock slot={slot} windowStart={8 * 60} disabled={false} onBook={onBook} />);
    const block = screen.getByTestId("study-ghost");
    expect(block).toHaveStyle({ top: "72px", height: "108px" });
    fireEvent.click(block);
    expect(onBook).toHaveBeenCalledWith(slot);
  });
});
