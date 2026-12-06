import { describe, expect, it } from "vitest";
import { atRiskVerdict, courseVerdicts, workloadVerdicts } from "@/lib/assistant/verdicts";
import type { AppointmentRow, CourseRow, DeadlineRow } from "@/lib/api/entity-types";
import type { StaleItem } from "@/lib/dashboard/stale-items";

const NOW = new Date("2026-12-06T18:00:00.000Z");
const HOUR = 3_600_000;
const stale = (extra: Partial<StaleItem> = {}): StaleItem => ({ id: "d1", kind: "deadline", title: "Term Paper", href: "/courses/deadlines/d1", updatedAt: NOW, daysSinceUpdate: 11, dueAt: new Date(NOW.getTime() + 2 * 24 * HOUR), neglectRatio: 1.2, ...extra });
const deadline = (id: string, hoursAway: number, extra: Partial<DeadlineRow> = {}) =>
  ({ id, title: id, course_id: "c1", due_at: new Date(NOW.getTime() + hoursAway * HOUR).toISOString(), status: "Not Started", person_id: null, deleted_at: null, ...extra }) as DeadlineRow;
const course = { id: "c1", name: "Advanced Algorithms I" } as CourseRow;
const session = (deadline_id: string) => ({ id: `s-${deadline_id}`, deadline_id, category: "Session", session_status: "planned", deleted_at: null }) as unknown as AppointmentRow;

describe("atRiskVerdict", () => {
  it("says nothing when nothing is at risk", () => {
    expect(atRiskVerdict([], NOW)).toBeNull();
  });

  it("talks about the most neglected item and offers to plan time for a deadline", () => {
    const verdict = atRiskVerdict([stale(), stale({ id: "d2", title: "Other" })], NOW);
    expect(verdict?.text).toContain("Term Paper");
    expect(verdict?.text).toContain("11 days");
    expect(verdict?.action).toEqual({ label: "Plan time", href: "/calendar" });
  });

  it("offers to open a task instead, since a task has no study session", () => {
    expect(atRiskVerdict([stale({ kind: "task", id: "t1", href: "/board/t1" })], NOW)?.action).toEqual({ label: "Open", href: "/board/t1" });
  });

  it("gives a new key when the item gets worse, so a dismissal does not hide it", () => {
    const quiet = atRiskVerdict([stale()], NOW)?.key;
    const urgent = atRiskVerdict([stale({ neglectRatio: 2.5 })], NOW)?.key;
    const late = atRiskVerdict([stale({ dueAt: new Date(NOW.getTime() - HOUR) })], NOW)?.key;
    expect(new Set([quiet, urgent, late]).size).toBe(3);
  });

  it("keeps the key and the wording while nothing changes", () => {
    expect(atRiskVerdict([stale()], NOW)).toEqual(atRiskVerdict([stale()], new Date(NOW.getTime() + 5 * 60_000)));
  });
});

describe("courseVerdicts", () => {
  it("names the course for each deadline due within three days with no session, soonest first", () => {
    const found = courseVerdicts([course], [deadline("later", 60), deadline("sooner", 30)], [], NOW);
    expect(found).toHaveLength(2);
    expect(found[0].text).toContain("sooner");
    expect(found[0].text).toContain("Advanced Algorithms I");
    expect(found[0].action?.href).toBe("/calendar");
  });

  it.each([
    ["has a session", [deadline("d", 30)], [session("d")]],
    ["is further than three days", [deadline("d", 80)], []],
    ["is past due", [deadline("d", -2)], []],
    ["is handed in", [deadline("d", 30, { status: "Submitted" })], []],
    ["is another person's", [deadline("d", 30, { person_id: "p" })], []],
  ])("says nothing when the deadline %s", (_name, deadlines, sessions) => {
    expect(courseVerdicts([course], deadlines as DeadlineRow[], sessions as AppointmentRow[], NOW)).toEqual([]);
  });

  it("gives a new key once the deadline is within a day", () => {
    const early = courseVerdicts([course], [deadline("d", 48)], [], NOW)[0].key;
    const close = courseVerdicts([course], [deadline("d", 10)], [], NOW)[0].key;
    expect(early).not.toBe(close);
  });
});

describe("workloadVerdicts", () => {
  it("puts a missing plan ahead of a quiet item", () => {
    const plan = courseVerdicts([course], [deadline("d", 30)], [], NOW);
    const quiet = atRiskVerdict([stale()], NOW);
    expect(workloadVerdicts(plan, quiet).map((verdict) => verdict.key.split(":")[0])).toEqual(["course", "at-risk"]);
  });
});
