import { useMemo } from "react";
import { useAppointments } from "@/hooks/useAppointments";
import { useArthurAccess } from "@/hooks/useArthurAccess";
import { useCourses } from "@/hooks/useCourses";
import { useDeadlines } from "@/hooks/useDeadlines";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useNowMinute } from "@/hooks/useNowMinute";
import { useTasks } from "@/hooks/useTasks";
import { canRead } from "@/lib/assistant/access";
import { arthurNotices, type Notice } from "@/lib/assistant/observations";
import { CALENDAR_APPOINTMENT_FILTERS, CALENDAR_LIST_FILTERS } from "@/lib/calendar/query-filters";
import { localDateKey } from "@/lib/local-date-key";

const NONE: Notice[] = [];

/** What is under the bell. A dismissal lasts the day: anything still true comes back tomorrow. */
export function useArthurNotices() {
  const { data: access } = useArthurAccess();
  const { data: courses } = useCourses(CALENDAR_LIST_FILTERS);
  const { data: deadlines } = useDeadlines(CALENDAR_LIST_FILTERS);
  const { data: tasks } = useTasks(CALENDAR_LIST_FILTERS);
  const { data: appointments } = useAppointments(CALENDAR_APPOINTMENT_FILTERS);
  const now = useNowMinute();
  const [dismissed, setDismissed] = useLocalStorage<{ day: string; ids: string[] }>("arthur-notices-dismissed", { day: "", ids: [] });

  const isShared = access ? canRead(access, "schedule") : null;
  const found = useMemo(() => {
    // All four, or a deadline whose study session has not arrived yet would be called unprepared.
    if (!isShared || !courses || !deadlines || !tasks || !appointments || !now) return NONE;
    return arthurNotices({ courses: courses.rows, deadlines: deadlines.rows, tasks: tasks.rows, appointments: appointments.rows }, new Date(now));
  }, [isShared, courses, deadlines, tasks, appointments, now]);

  const today = localDateKey(new Date(now ?? 0));
  const gone = dismissed.day === today ? dismissed.ids : [];

  return {
    notices: found.filter((notice) => !gone.includes(notice.id)),
    /** False only once it is known that he may not read the schedule. */
    isShared: isShared !== false,
    dismiss: (ids: string[]) => setDismissed({ day: today, ids: [...gone, ...ids] }),
  };
}
