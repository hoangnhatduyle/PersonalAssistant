import { describe, expect, it } from "vitest";
import { arthurNotices, overlapNotices, pastDueNotices, unpreparedNotices } from "@/lib/assistant/observations";
import type { AppointmentRow, CourseRow, DeadlineRow, TaskRow } from "@/lib/api/entity-types";
import type { CalendarEvent, DayColumn } from "@/lib/calendar/build-week-events";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const deadline = (id: string, due_at: string, extra: Partial<DeadlineRow> = {}) => ({ id, title: id, due_at, status: "Not Started", person_id: null, deleted_at: null, ...extra }) as DeadlineRow;
const task = (id: string, due_at: string | null, extra: Partial<TaskRow> = {}) => ({ id, title: id, due_at, status: "Open", person_id: null, deleted_at: null, ...extra }) as TaskRow;
const session = (deadline_id: string, extra: Partial<AppointmentRow> = {}) => ({ id: `s-${deadline_id}`, deadline_id, category: "Session", session_status: "planned", deleted_at: null, ...extra }) as unknown as AppointmentRow;

describe("past due", () => {
  it.each(["2026-06-15T11:59:00.000Z", "2026-06-15T23:00:00+12:00", "2026-06-15T04:00:00-07:00"])("counts an instant before now however its zone is written (%s)", (due) => {
    expect(pastDueNotices([deadline("Essay", due)], [], NOW)).toMatchObject([{ id: "past-due:Essay", title: "Essay", href: "/courses/deadlines/Essay" }]);
  });

  it("gives one notice for each open deadline and task of the user's own, longest overdue first", () => {
    const found = pastDueNotices(
      [deadline("a", "2026-06-10T00:00:00Z"), deadline("done", "2026-06-01T00:00:00Z", { status: "Completed" }), deadline("hers", "2026-06-01T00:00:00Z", { person_id: "p" }), deadline("later", "2026-06-16T00:00:00Z")],
      [task("b", "2026-06-01T00:00:00Z"), task("undated", null), task("closed", "2026-06-14T00:00:00Z", { status: "Done" })],
      NOW,
    );
    expect(found.map((notice) => notice.title)).toEqual(["b", "a"]);
    expect(found[0]).toMatchObject({ href: "/board", detail: expect.stringMatching(/^Past due/) });
  });
});

describe("due soon with no study session", () => {
  it("lists each deadline within 48 hours that has none, soonest first", () => {
    const found = unpreparedNotices([deadline("Second", "2026-06-17T11:00:00Z"), deadline("First", "2026-06-16T09:00:00+02:00")], [], NOW);
    expect(found.map((notice) => notice.title)).toEqual(["First", "Second"]);
  });

  it.each([
    ["it has a session", [deadline("d", "2026-06-16T00:00:00Z")], [session("d")]],
    ["it is further off", [deadline("d", "2026-06-17T12:00:01Z")], []],
    ["it is already past due", [deadline("d", "2026-06-15T00:00:00Z")], []],
    ["it is handed in", [deadline("d", "2026-06-16T00:00:00Z", { status: "Submitted" })], []],
  ])("says nothing when %s", (_name, deadlines, sessions) => {
    expect(unpreparedNotices(deadlines as DeadlineRow[], sessions as AppointmentRow[], NOW)).toEqual([]);
  });

  it("does not count a session that was skipped or removed", () => {
    for (const gone of [{ session_status: "skipped" }, { deleted_at: "2026-06-01T00:00:00Z" }]) {
      expect(unpreparedNotices([deadline("d", "2026-06-16T00:00:00Z")], [session("d", gone as Partial<AppointmentRow>)], NOW)).toHaveLength(1);
    }
  });
});

describe("overlapping calendar items", () => {
  const event = (title: string, startMinutes: number, endMinutes: number, extra: Partial<CalendarEvent> = {}) => ({ id: title, title, kind: "appointment", startMinutes, endMinutes, personId: null, ...extra }) as CalendarEvent;
  const day = (date: string, dayOfWeek: number, events: CalendarEvent[]) => ({ date, dayOfWeek, events }) as DayColumn;

  it("gives a notice for each clash", () => {
    const found = overlapNotices([day("2026-06-15", 1, [event("Lab", 600, 700), event("Dentist", 660, 720)])]);
    expect(found).toEqual([{ id: "overlap:2026-06-15:Lab:Dentist", title: '"Lab" and "Dentist"', detail: "Overlap on Monday, Jun 15", href: "/calendar" }]);
  });

  it.each([
    ["they only touch", [event("a", 600, 660), event("b", 660, 720)]],
    ["one is a due-time marker", [event("a", 600, 660), event("b", 630, 675, { kind: "deadline" })]],
    ["one is a tracked person's", [event("a", 600, 660), event("b", 630, 690, { personId: "p" })]],
  ])("says nothing when %s", (_name, events) => {
    expect(overlapNotices([day("2026-06-15", 1, events)])).toEqual([]);
  });
});

describe("all of Arthur's notices", () => {
  const appointment = (id: string, date: string, time: string) => ({ id, title: id, date, time, duration_minutes: 60, category: "Personal", meeting_blocks: [], deleted_at: null }) as unknown as AppointmentRow;
  const now = new Date(2026, 5, 15, 12);

  it("looks for clashes over today and the six days after, across the week's end", () => {
    const found = arthurNotices(
      {
        courses: [] as CourseRow[],
        deadlines: [],
        tasks: [],
        appointments: [
          appointment("gone", "2026-06-14", "10:00"), appointment("gone too", "2026-06-14", "10:30"),
          appointment("soon", "2026-06-21", "10:00"), appointment("soon too", "2026-06-21", "10:30"),
          appointment("far", "2026-06-22", "10:00"), appointment("far too", "2026-06-22", "10:30"),
        ],
      },
      now,
    );
    expect(found.map((notice) => notice.title)).toEqual(['"soon" and "soon too"']);
  });
});
