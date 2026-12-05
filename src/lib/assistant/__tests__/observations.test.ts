import { describe, expect, it } from "vitest";
import { overlapObservation, pastDueObservation, unpreparedObservation, workloadObservation } from "@/lib/assistant/observations";
import type { AppointmentRow, DeadlineRow, TaskRow } from "@/lib/api/entity-types";
import type { CalendarEvent, DayColumn } from "@/lib/calendar/build-week-events";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const deadline = (id: string, due_at: string, extra: Partial<DeadlineRow> = {}) => ({ id, title: id, due_at, status: "Not Started", person_id: null, deleted_at: null, ...extra }) as DeadlineRow;
const task = (id: string, due_at: string | null, extra: Partial<TaskRow> = {}) => ({ id, title: id, due_at, status: "Open", person_id: null, deleted_at: null, ...extra }) as TaskRow;
const session = (deadline_id: string, extra: Partial<AppointmentRow> = {}) => ({ id: `s-${deadline_id}`, deadline_id, category: "Session", session_status: "planned", deleted_at: null, ...extra }) as unknown as AppointmentRow;

describe("past due", () => {
  it.each(["2026-06-15T11:59:00.000Z", "2026-06-15T23:00:00+12:00", "2026-06-15T04:00:00-07:00"])("counts an instant before now however its zone is written (%s)", (due) => {
    expect(pastDueObservation([deadline("Essay", due)], [], NOW)?.text).toBe('"Essay" is past due, sir.');
  });

  it("counts open deadlines and tasks of the user's own, and nothing else", () => {
    const found = pastDueObservation(
      [deadline("a", "2026-06-01T00:00:00Z"), deadline("done", "2026-06-01T00:00:00Z", { status: "Completed" }), deadline("hers", "2026-06-01T00:00:00Z", { person_id: "p" }), deadline("later", "2026-06-16T00:00:00Z")],
      [task("b", "2026-06-14T00:00:00Z"), task("undated", null), task("closed", "2026-06-14T00:00:00Z", { status: "Done" })],
      NOW,
    );
    expect(found?.text).toBe("2 items are past due, sir.");
  });

  it("says nothing when nothing is", () => {
    expect(pastDueObservation([], [], NOW)).toBeNull();
  });
});

describe("due soon with no study session", () => {
  it("names the soonest deadline within 48 hours that has none", () => {
    const found = unpreparedObservation([deadline("Second", "2026-06-17T11:00:00Z"), deadline("First", "2026-06-16T09:00:00+02:00")], [], NOW);
    expect(found).toMatchObject({ text: '"First" is due within two days with no study session, sir.', href: "/courses/deadlines/First" });
  });

  it.each([
    ["it has a session", [deadline("d", "2026-06-16T00:00:00Z")], [session("d")]],
    ["it is further off", [deadline("d", "2026-06-17T12:00:01Z")], []],
    ["it is already past due", [deadline("d", "2026-06-15T00:00:00Z")], []],
    ["it is finished", [deadline("d", "2026-06-16T00:00:00Z", { status: "Submitted" })], []],
  ])("says nothing when %s", (_name, deadlines, sessions) => {
    expect(unpreparedObservation(deadlines as DeadlineRow[], sessions as AppointmentRow[], NOW)).toBeNull();
  });

  it("does not count a session that was skipped or removed", () => {
    for (const gone of [{ session_status: "skipped" }, { deleted_at: "2026-06-01T00:00:00Z" }]) {
      expect(unpreparedObservation([deadline("d", "2026-06-16T00:00:00Z")], [session("d", gone as Partial<AppointmentRow>)], NOW)).not.toBeNull();
    }
  });

  it("puts what is past due first", () => {
    expect(workloadObservation([deadline("late", "2026-06-01T00:00:00Z"), deadline("soon", "2026-06-16T00:00:00Z")], [], [], NOW)?.id).toBe("past-due");
  });
});

describe("overlapping calendar items", () => {
  const event = (title: string, startMinutes: number, endMinutes: number, extra: Partial<CalendarEvent> = {}) => ({ id: title, title, kind: "appointment", startMinutes, endMinutes, personId: null, ...extra }) as CalendarEvent;
  const day = (dayOfWeek: number, events: CalendarEvent[]) => ({ dayOfWeek, events }) as DayColumn;

  it("names the first clash of the week and counts the rest", () => {
    const found = overlapObservation([day(1, [event("Lab", 600, 700), event("Dentist", 660, 720)]), day(2, [event("A", 60, 120), event("B", 90, 150)])]);
    expect(found?.text).toBe('"Lab" and "Dentist" overlap on Monday, sir, and 1 more clash this week.');
  });

  it.each([
    ["they only touch", [event("a", 600, 660), event("b", 660, 720)]],
    ["one is a due-time marker", [event("a", 600, 660), event("b", 630, 675, { kind: "deadline" })]],
    ["one is a tracked person's", [event("a", 600, 660), event("b", 630, 690, { personId: "p" })]],
  ])("says nothing when %s", (_name, events) => {
    expect(overlapObservation([day(1, events)])).toBeNull();
  });
});
