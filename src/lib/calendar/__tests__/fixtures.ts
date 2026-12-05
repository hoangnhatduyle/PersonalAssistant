import type { CourseRow, DeadlineRow, TaskRow, PersonRow, AppointmentRow } from "@/lib/api/entity-types";
import type { MeetingBlock } from "@/lib/calendar/recurrence";

export function makeMeetingBlock(overrides: Partial<MeetingBlock> = {}): MeetingBlock {
  return {
    days: [1, 3, 5],
    startMinutes: 10 * 60,
    endMinutes: 10 * 60 + 50,
    ...overrides,
  };
}

export function makeCourse(overrides: Partial<CourseRow> = {}): CourseRow {
  return {
    id: "c-1",
    name: "Algorithms",
    code: null,
    term: null,
    meeting_blocks: [],
    recurrence_start_date: null,
    recurrence_end_date: null,
    location: null,
    instructor: null,
    grade: null,
    reflection: null,
    reminders_enabled: true,
    reminder_lead_minutes: 60,
    person_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    deleted_at: null,
    user_id: "u-1",
    ...overrides,
  };
}

export function makeDeadline(overrides: Partial<DeadlineRow> = {}): DeadlineRow {
  return {
    id: "d-1",
    course_id: "c-1",
    title: "Deadline",
    due_at: "2026-01-05T00:00:00Z",
    priority: null,
    estimated_hours: null,
    progress_percent: null,
    progress_note: null,
    recurrence_days: [],
    recurrence_end_date: null,
    recurrence_series_id: null,
    recurrence_spawned_at: null,
    recurrence_anchor_due_at: null,
    status: "Not Started",
    person_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    acknowledged_at: null,
    completed_at: null,
    deleted_at: null,
    user_id: "u-1",
    ...overrides,
  };
}

export function makeTask(overrides: Partial<TaskRow> = {}): TaskRow {
  return {
    id: "t-1",
    title: "Task",
    due_at: "2026-01-05T00:00:00Z",
    is_long_term: false,
    status: "Open",
    tags: [],
    reminders_enabled: true,
    reminder_lead_minutes: 30,
    person_id: null,
    priority: null,
    estimated_hours: null,
    progress_percent: null,
    progress_note: null,
    list_id: null,
    position: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    acknowledged_at: null,
    completed_at: null,
    deleted_at: null,
    user_id: "u-1",
    ...overrides,
  };
}

export function makeAppointment(overrides: Partial<AppointmentRow> = {}): AppointmentRow {
  return {
    id: "a-1",
    title: "Job Search Webinar",
    date: "2026-01-05",
    category: "Career",
    time: "14:00",
    location: null,
    notes: [],
    reminders_enabled: true,
    reminder_lead_minutes: 30,
    deadline_id: null,
    duration_minutes: 60,
    session_status: null,
    progress_percent: null,
    progress_note: null,
    event_status: "planned",
    meeting_blocks: [],
    recurrence_start_date: null,
    recurrence_end_date: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    deleted_at: null,
    user_id: "u-1",
    ...overrides,
  };
}

export function makePerson(overrides: Partial<PersonRow> = {}): PersonRow {
  return {
    id: "p-1",
    name: "Chau",
    color: "#ec4899",
    relationship: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    deleted_at: null,
    user_id: "u-1",
    ...overrides,
  };
}
