import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ schedule: "propose" as string, deadlines: [] as object[] }));
vi.mock("@/hooks/useArthurAccess", () => ({ useArthurAccess: () => ({ data: { schedule: state.schedule } }) }));
vi.mock("@/hooks/useCourses", () => ({ useCourses: () => ({ data: { rows: [] } }) }));
vi.mock("@/hooks/useTasks", () => ({ useTasks: () => ({ data: { rows: [] } }) }));
vi.mock("@/hooks/useAppointments", () => ({ useAppointments: () => ({ data: { rows: [] } }) }));
vi.mock("@/hooks/useDeadlines", () => ({ useDeadlines: () => ({ data: { rows: state.deadlines } }) }));
vi.mock("@/hooks/useNowMinute", () => ({ useNowMinute: () => Date.now() }));

import { NotificationBell } from "../NotificationBell";

const late = (id: string) => ({ id, title: `Late ${id}`, due_at: "2020-01-01T00:00:00Z", status: "Not Started", person_id: null, deleted_at: null });
const bell = () => screen.getByRole("button", { name: /^Notifications/ });
const open = () => fireEvent.click(bell());

beforeEach(() => {
  window.localStorage.clear();
  state.schedule = "propose";
  state.deadlines = [late("1"), late("2")];
});

describe("NotificationBell", () => {
  it("counts what needs attention and lists it only when opened", () => {
    render(<NotificationBell />);
    expect(bell()).toHaveAccessibleName("Notifications, 2 new");
    expect(screen.getByTestId("notification-count")).toHaveTextContent("2");
    expect(screen.queryByText("Late 1")).not.toBeInTheDocument();
    open();
    expect(screen.getByRole("link", { name: /Late 1/ })).toHaveAttribute("href", "/courses/deadlines/1");
  });

  it("drops one, or all of them, for the day", () => {
    const first = render(<NotificationBell />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss: Late 1" }));
    expect(bell()).toHaveAccessibleName("Notifications, 1 new");
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByText("Nothing needs you, sir.")).toBeInTheDocument();
    first.unmount();
    render(<NotificationBell />);
    expect(screen.queryByTestId("notification-count")).not.toBeInTheDocument();
  });

  it("brings them back the next day", () => {
    window.localStorage.setItem("arthur-notices-dismissed", JSON.stringify({ day: "2000-01-01", ids: ["past-due:1", "past-due:2"] }));
    render(<NotificationBell />);
    expect(screen.getByTestId("notification-count")).toHaveTextContent("2");
  });

  it("caps a long count", () => {
    state.deadlines = Array.from({ length: 101 }, (_, index) => late(String(index)));
    render(<NotificationBell />);
    expect(screen.getByTestId("notification-count")).toHaveTextContent("99+");
  });

  it("reports nothing from a schedule he may not read, and says why", () => {
    state.schedule = "off";
    render(<NotificationBell />);
    expect(screen.queryByTestId("notification-count")).not.toBeInTheDocument();
    open();
    expect(screen.getByText(/not given me access to your schedule/i)).toBeInTheDocument();
  });
});
