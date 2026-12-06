"use client";

import { useEffect, useState } from "react";
import { setVisibleWeek } from "@/lib/assistant/page-hint";
import { localDateKey } from "@/lib/local-date-key";
import { useCourses } from "@/hooks/useCourses";
import { useDeadlines } from "@/hooks/useDeadlines";
import { useTasks } from "@/hooks/useTasks";
import { usePeople } from "@/hooks/usePeople";
import { useAppointments } from "@/hooks/useAppointments";
import { useSettings } from "@/hooks/useSettings";
import { useUserTimezone } from "@/hooks/useUserTimezone";
import { buildWeekGridData, type CalendarEvent, type DayColumn } from "@/lib/calendar/build-week-events";
import { CALENDAR_APPOINTMENT_FILTERS, CALENDAR_LIST_FILTERS } from "@/lib/calendar/query-filters";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { StudySuggestions } from "@/components/arthur/StudySuggestions";
import { useStudySuggestions } from "@/hooks/useStudySuggestions";
import { extendWindowForSlots } from "@/lib/assistant/study-slots";
import { WeekGrid } from "@/components/calendar/WeekGrid";
import { DayView } from "@/components/calendar/DayView";
import { CalendarLegend } from "@/components/calendar/CalendarLegend";
import { AppointmentsTimeline } from "@/components/calendar/AppointmentsTimeline";
import { CreateEventDialog } from "@/components/calendar/CreateEventDialog";
import { EventTimeDialog } from "@/components/calendar/EventTimeDialog";
import { RecurringScopeDialog } from "@/components/calendar/RecurringScopeDialog";
import { useCalendarEventEdit } from "@/hooks/useCalendarEventEdit";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { CreateRequest } from "@/components/calendar/DayColumnEvents";
import {
  PersonFilterToggle,
  defaultPersonFilterSelection,
  type PersonFilterSelection,
} from "@/components/calendar/PersonFilterToggle";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Skeleton } from "@/components/ui/Skeleton";
import { Button } from "@/components/ui/Button";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NO_DAYS: DayColumn[] = [];

/** Sunday-start week bounds for `referenceDate` — mirrors build-week-events.ts's own startOfWeek. */
function weekRangeFor(referenceDate: Date): { start: Date; end: Date } {
  const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  start.setDate(start.getDate() - start.getDay());
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { start, end };
}

function formatWeekRange(start: Date, end: Date): string {
  const sameMonth = start.getMonth() === end.getMonth();
  const startLabel = start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const endLabel = end.toLocaleDateString(undefined, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" });
  return `${startLabel} – ${endLabel}`;
}

/** Week offset and weekday index for a `YYYY-MM-DD` target, relative to today's week. */
function locateDate(isoDate: string | undefined): { weekOffset: number; dayIndex: number } | null {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  if (Number.isNaN(target.getTime())) return null;
  const targetWeek = weekRangeFor(target).start.getTime();
  const thisWeek = weekRangeFor(new Date()).start.getTime();
  return { weekOffset: Math.round((targetWeek - thisWeek) / WEEK_MS), dayIndex: target.getDay() };
}

export function WeekGridContainer({ initialDate }: { initialDate?: string } = {}) {
  const [located] = useState(() => locateDate(initialDate));
  // Whole-week offset from the current week (0 = this week, -1 = last week, 1 = next week).
  const [weekOffset, setWeekOffset] = useState(located?.weekOffset ?? 0);
  // Below `md`, the grid shows one day at a time instead of all 7 columns —
  // scrolling a squeezed 7-column week on a phone is unusable.
  const isMobile = useMediaQuery("(max-width: 767px)");
  // Index into weekGrid.days (0 = Sunday .. 6 = Saturday) for the mobile day view.
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => located?.dayIndex ?? new Date().getDay());
  const { data: courses, isLoading: coursesLoading } = useCourses(CALENDAR_LIST_FILTERS);
  const { data: deadlines, isLoading: deadlinesLoading } = useDeadlines(CALENDAR_LIST_FILTERS);
  const { data: tasks, isLoading: tasksLoading } = useTasks(CALENDAR_LIST_FILTERS);
  const { data: people, isLoading: peopleLoading } = usePeople();
  // Not part of isLoading: owner_color just falls back to the default course tone until it arrives.
  const { data: settings } = useSettings();
  // Deadlines and tasks are placed by the profile zone, the zone their due dates are shown in everywhere else.
  const timeZone = useUserTimezone();
  // Same filters object as AppointmentsTimeline's own fetch below, so
  // TanStack Query dedupes this into the one request/cache entry.
  const { data: appointments, isLoading: appointmentsLoading } = useAppointments(CALENDAR_APPOINTMENT_FILTERS);
  // Drag/resize/dialog changes: written optimistically, with a confirmation first when a deadline/task would land in the past
  // and a "This occurrence / All occurrences" question for a recurring course or appointment (which needs its weekly pattern).
  const edit = useCalendarEventEdit(timeZone, (event) => {
    const rows = event.kind === "course" ? courses?.rows : appointments?.rows;
    return rows?.find((row) => row.id === event.entityId)?.meeting_blocks ?? null;
  });
  // null = untouched, falls back to Mine only (tracked people are opt-in
  // via the toggle). Once the user interacts, personFilter holds their exact selection —
  // including an intentionally empty set — so each person can be toggled
  // independently (e.g. Mine + Châu at the same time).
  const [personFilter, setPersonFilter] = useState<PersonFilterSelection | null>(null);
  // Set by an empty-slot click in WeekGrid/DayView; drives CreateEventDialog.
  const [createRequest, setCreateRequest] = useState<CreateRequest | null>(null);
  // Set by an "Adjust time" button on a block; drives EventTimeDialog (the phone/keyboard way to edit).
  const [adjustEvent, setAdjustEvent] = useState<CalendarEvent | null>(null);

  // So that Arthur, asked from this page, knows which week is on screen.
  useEffect(() => {
    setVisibleWeek(localDateKey(weekRangeFor(new Date(Date.now() + weekOffset * WEEK_MS)).start));
    return () => setVisibleWeek(null);
  }, [weekOffset]);

  const isLoading = coursesLoading || deadlinesLoading || tasksLoading || peopleLoading || appointmentsLoading;
  const selection = personFilter ?? defaultPersonFilterSelection();

  const matchesFilter = (personId: string | null) => selection.has(personId ?? "me");

  // Appointments have no person_id — the People feature doesn't apply to
  // them — so they're gated on the "me" bucket as a whole rather than
  // per-row like courses/tasks. Deadlines are passed through unfiltered by
  // the toggle — buildWeekGridData itself unconditionally excludes a
  // tracked person's Deadline (see its own comment), so toggling a person
  // on/off here never affects whether their Deadlines show — they never do.
  const today = new Date();
  const referenceDate = new Date(today.getTime() + weekOffset * WEEK_MS);

  const weekGrid = isLoading
    ? null
    : buildWeekGridData(
        (courses?.rows ?? []).filter((course) => matchesFilter(course.person_id)),
        deadlines?.rows ?? [],
        (tasks?.rows ?? []).filter((task) => matchesFilter(task.person_id)),
        people?.rows ?? [],
        referenceDate,
        matchesFilter(null) ? (appointments?.rows ?? []) : [],
        today,
        settings?.owner_color,
        timeZone,
      );

  const study = useStudySuggestions({ deadlines: deadlines?.rows ?? [], appointments: appointments?.rows ?? [], days: weekGrid?.days ?? NO_DAYS });
  // The hours stretch if a suggested block would fall outside them.
  const gridWindow = weekGrid ? extendWindowForSlots(weekGrid, study.slots) : null;

  // Day nav rolls into the adjacent week at the Sun/Sat edge so it reads as
  // continuous day-by-day movement rather than two independent controls.
  const goToPrevDay = () => {
    if (selectedDayIndex === 0) {
      setWeekOffset((offset) => offset - 1);
      setSelectedDayIndex(6);
    } else {
      setSelectedDayIndex((index) => index - 1);
    }
  };

  const goToNextDay = () => {
    if (selectedDayIndex === 6) {
      setWeekOffset((offset) => offset + 1);
      setSelectedDayIndex(0);
    } else {
      setSelectedDayIndex((index) => index + 1);
    }
  };

  const goToToday = () => {
    setWeekOffset(0);
    setSelectedDayIndex(new Date().getDay());
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Chronos</p>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold text-text-primary">
              {weekOffset === 0 ? "This week" : formatWeekRange(weekRangeFor(referenceDate).start, weekRangeFor(referenceDate).end)}
            </h1>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wide text-text-eyebrow">Week</span>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Previous week"
                title="Previous week"
                onClick={() => setWeekOffset((offset) => offset - 1)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4">
                  <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={goToToday}
                disabled={weekOffset === 0}
              >
                Today
              </Button>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Next week"
                title="Next week"
                onClick={() => setWeekOffset((offset) => offset + 1)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4">
                  <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <CalendarLegend people={people?.rows ?? []} selection={selection} ownerColor={settings?.owner_color} />
          {(people?.rows.length ?? 0) > 0 && (
            <PersonFilterToggle people={people?.rows ?? []} value={selection} onChange={setPersonFilter} />
          )}
        </div>
      </div>

      {weekGrid && <StudySuggestions slots={study.slots} booking={study.booking} onBook={study.book} onDismiss={study.dismiss} seedDay={localDateKey(today)} />}

      {!weekGrid || !gridWindow ? (
        <Skeleton className="h-[75vh] min-h-96 w-full" />
      ) : (
        <GlassPanel className="p-4">
          {isMobile ? (
            <DayView
              day={weekGrid.days[selectedDayIndex]}
              hourMarks={gridWindow.hourMarks}
              windowStart={gridWindow.windowStart}
              windowEnd={gridWindow.windowEnd}
              onPrevDay={goToPrevDay}
              onNextDay={goToNextDay}
              onCreateRequest={setCreateRequest}
              onEditEvent={edit.commit}
              onAdjustTime={setAdjustEvent}
              suggestions={study.slots}
              isBooking={study.booking}
              onBookSuggestion={(slot) => study.book([slot])}
            />
          ) : (
            <WeekGrid
              days={weekGrid.days}
              hourMarks={gridWindow.hourMarks}
              windowStart={gridWindow.windowStart}
              windowEnd={gridWindow.windowEnd}
              onCreateRequest={setCreateRequest}
              onEditEvent={edit.commit}
              onAdjustTime={setAdjustEvent}
              suggestions={study.slots}
              isBooking={study.booking}
              onBookSuggestion={(slot) => study.book([slot])}
            />
          )}
        </GlassPanel>
      )}

      <CreateEventDialog request={createRequest} onClose={() => setCreateRequest(null)} />
      <EventTimeDialog
        event={adjustEvent}
        onClose={() => setAdjustEvent(null)}
        onSkip={(event) => {
          edit.skip(event);
          setAdjustEvent(null);
        }}
        onRevert={(event) => {
          edit.revert(event);
          setAdjustEvent(null);
        }}
        onSave={(event, times) => {
          edit.commit(event, times);
          setAdjustEvent(null);
        }}
      />
      <RecurringScopeDialog title={edit.scope?.event.title ?? null} onThis={edit.chooseThis} onAll={edit.chooseAll} onCancel={edit.cancelScope} />
      <ConfirmDialog
        open={edit.pending !== null}
        onClose={edit.cancelPending}
        onConfirm={edit.confirmPending}
        title="Move into the past?"
        confirmLabel="Move anyway"
        destructive={false}
        description={<>&ldquo;{edit.pending?.title}&rdquo; would be due before now, so it will show as overdue. Move it anyway?</>}
      />
      <AppointmentsTimeline />
    </div>
  );
}
