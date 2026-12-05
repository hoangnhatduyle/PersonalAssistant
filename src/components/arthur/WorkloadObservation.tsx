"use client";

import { Observation } from "@/components/arthur/Observation";
import { useAppointments } from "@/hooks/useAppointments";
import { useDeadlines } from "@/hooks/useDeadlines";
import { useNowMinute } from "@/hooks/useNowMinute";
import { useTasks } from "@/hooks/useTasks";
import { workloadObservation } from "@/lib/assistant/observations";
import { CALENDAR_APPOINTMENT_FILTERS, CALENDAR_LIST_FILTERS } from "@/lib/calendar/query-filters";

/** What Arthur notices on Today and Workload. Reads the largest page, shared with the calendar's cache. */
export function WorkloadObservation() {
  const { data: deadlines } = useDeadlines(CALENDAR_LIST_FILTERS);
  const { data: tasks } = useTasks(CALENDAR_LIST_FILTERS);
  const { data: appointments } = useAppointments(CALENDAR_APPOINTMENT_FILTERS);
  const now = useNowMinute();
  // All three, or a deadline whose study session has not arrived yet would be called unprepared.
  if (!deadlines || !tasks || !appointments || !now) return null;
  return <Observation observation={workloadObservation(deadlines.rows, tasks.rows, appointments.rows, new Date(now))} />;
}
