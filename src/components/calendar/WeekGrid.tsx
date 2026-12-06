"use client";

import { useEffect, useRef, useState } from "react";
import { DayColumnEvents, type CreateRequest } from "@/components/calendar/DayColumnEvents";
import type { StudySlot } from "@/lib/assistant/study-slots";
import { formatMinutesOfDay } from "@/lib/calendar/recurrence";
import { layoutDayEvents, PIXELS_PER_MINUTE, weekGridHeightPx } from "@/lib/calendar/layout-day-events";
import type { CalendarEvent, DayColumn } from "@/lib/calendar/build-week-events";
import type { EventTimes } from "@/lib/calendar/drag-math";

type Props = {
  days: DayColumn[];
  hourMarks: number[];
  windowStart: number;
  windowEnd: number;
  onCreateRequest: (request: CreateRequest) => void;
  onEditEvent?: (event: CalendarEvent, times: EventTimes) => void;
  onAdjustTime?: (event: CalendarEvent) => void;
  suggestions?: readonly StudySlot[];
  isBooking?: boolean;
  onBookSuggestion?: (slot: StudySlot) => void;
};

const TIME_AXIS_WIDTH_PX = 64;
const MIN_DAY_COLUMN_WIDTH_PX = 110;

export function WeekGrid({ days, hourMarks, windowStart, windowEnd, onCreateRequest, onEditEvent, onAdjustTime, suggestions = [], isBooking, onBookSuggestion }: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [dayColumnWidthPx, setDayColumnWidthPx] = useState(MIN_DAY_COLUMN_WIDTH_PX);
  const gridHeightPx = weekGridHeightPx(windowStart, windowEnd);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const measure = () => {
      const width = grid.clientWidth - TIME_AXIS_WIDTH_PX;
      setDayColumnWidthPx(Math.max(width / 7, MIN_DAY_COLUMN_WIDTH_PX));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  return (
    <div data-calendar-scroll className="isolate max-h-[75vh] overflow-auto">
      <div ref={gridRef} className="grid min-w-[860px] grid-cols-[64px_repeat(7,1fr)]">
        <div />
        {days.map((day) => (
          <div
            key={day.key}
            className={`border-b px-2 pb-2 text-center ${day.isToday ? "border-accent-teal" : "border-panel-border"}`}
          >
            <p className={`font-mono text-xs uppercase tracking-wide ${day.isToday ? "text-accent-teal" : "text-text-eyebrow"}`}>
              {day.label}
            </p>
          </div>
        ))}

        <div className="relative" style={{ height: gridHeightPx }}>
          {hourMarks.map((minute) => (
            <span
              key={minute}
              className="absolute right-2 -translate-y-1/2 font-mono text-[10px] text-text-secondary"
              style={{ top: (minute - windowStart) * PIXELS_PER_MINUTE }}
            >
              {formatMinutesOfDay(minute)}
            </span>
          ))}
        </div>

        {days.map((day) => (
          <DayColumnEvents
            key={day.key}
            isToday={day.isToday}
            date={day.date}
            events={layoutDayEvents(day.events, windowStart, dayColumnWidthPx)}
            hourMarks={hourMarks}
            windowStart={windowStart}
            gridHeightPx={gridHeightPx}
            onCreateRequest={onCreateRequest}
            onEditEvent={onEditEvent}
            onAdjustTime={onAdjustTime}
            suggestions={suggestions.filter((slot) => slot.date === day.date)}
            isBooking={isBooking}
            onBookSuggestion={onBookSuggestion}
          />
        ))}
      </div>
    </div>
  );
}
