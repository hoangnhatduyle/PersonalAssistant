import { canRead } from "@/lib/assistant/access";
import type { PageContext } from "@/lib/assistant/page-context";
import type { EntityContext } from "@/lib/voice/intent";

const HINT = 'When they say "this", "here" or "it" without naming something else, they mean what is on that page.';

/**
 * What is on the page, from the user's own entity context only: an id that is
 * not in it (someone else's, deleted, or not shared under Access) yields
 * nothing.
 */
function subject(page: PageContext, context: EntityContext): string | null {
  const schedule = canRead(context.access, "schedule");
  switch (page.kind) {
    case "deadline": {
      const deadline = context.deadlines.find((row) => row.id === page.id);
      return deadline ? `the deadline ${JSON.stringify(deadline.title)} (deadline_id ${deadline.id}); sessions with that deadline_id are its study sessions` : null;
    }
    case "course": {
      const course = context.courses.find((row) => row.id === page.id);
      return course ? `the course ${JSON.stringify([course.code, course.name].filter(Boolean).join(" "))} (course_id ${course.id})` : null;
    }
    case "task": {
      const task = context.tasks.find((row) => row.id === page.id);
      return task ? `the task ${JSON.stringify(task.title)} (id ${task.id})` : null;
    }
    case "today":
      return schedule ? "the Today page" : null;
    case "workload":
      return schedule ? "the Workload page (their courses, deadlines and board)" : null;
    case "calendar":
      return schedule ? `the Calendar${page.week ? `, showing the week that starts on ${page.week}` : ""}` : null;
    case "library":
      return canRead(context.access, "knowledge") ? "their saved knowledge" : null;
  }
}

/** The one line added to a turn or a call about where the user is; empty when there is nothing to say. */
export function describePage(page: PageContext | null | undefined, context: EntityContext): string {
  const viewing = page ? subject(page, context) : null;
  return viewing ? `\n\nThe user is viewing ${viewing} right now. ${HINT}` : "";
}
