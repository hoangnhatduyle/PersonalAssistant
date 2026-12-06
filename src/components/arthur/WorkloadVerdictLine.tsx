"use client";

import { useMemo } from "react";
import { ArthurVerdictLine } from "@/components/arthur/ArthurVerdictLine";
import { useAppointments } from "@/hooks/useAppointments";
import { useCourses } from "@/hooks/useCourses";
import { useDeadlines } from "@/hooks/useDeadlines";
import { useNowMinute } from "@/hooks/useNowMinute";
import { useTaskActivity, useTasks } from "@/hooks/useTasks";
import { atRiskVerdict, courseVerdicts, workloadVerdicts } from "@/lib/assistant/verdicts";
import { CALENDAR_APPOINTMENT_FILTERS, CALENDAR_LIST_FILTERS } from "@/lib/calendar/query-filters";
import { buildStaleItems } from "@/lib/dashboard/stale-items";

/**
 * Arthur's one line at the top of the Workload pages: the same verdicts as the
 * Course and At Risk cards on Today, the most pressing first. Waits for all the
 * data, since a deadline whose study session has not arrived would read as unplanned.
 */
export function WorkloadVerdictLine() {
  const { data: courses } = useCourses(CALENDAR_LIST_FILTERS);
  const { data: deadlines } = useDeadlines(CALENDAR_LIST_FILTERS);
  const { data: tasks } = useTasks(CALENDAR_LIST_FILTERS);
  const { data: appointments } = useAppointments(CALENDAR_APPOINTMENT_FILTERS);
  const { data: activity } = useTaskActivity();
  const nowMinute = useNowMinute();

  const verdicts = useMemo(() => {
    if (!courses || !deadlines || !tasks || !appointments || !activity || !nowMinute) return [];
    const now = new Date(nowMinute);
    const mine = tasks.rows.filter((task) => task.person_id === null);
    const touched = new Map(activity.map((entry) => [entry.taskId, new Date(entry.lastActivityAt)]));
    const stale = buildStaleItems(deadlines.rows, mine, appointments.rows, touched, now);
    return workloadVerdicts(courseVerdicts(courses.rows, deadlines.rows, appointments.rows, now), atRiskVerdict(stale, now));
  }, [courses, deadlines, tasks, appointments, activity, nowMinute]);

  return <ArthurVerdictLine verdicts={verdicts} />;
}
