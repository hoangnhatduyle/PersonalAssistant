/** Mirrors the checks in supabase/migrations/0067_about_entries_course_grades.sql. */
export const ABOUT_CATEGORIES = ["education", "work", "plan", "personal", "preference"] as const;
export type AboutCategory = (typeof ABOUT_CATEGORIES)[number];

export const ABOUT_STATUSES = ["current", "planned", "past"] as const;
export type AboutStatus = (typeof ABOUT_STATUSES)[number];

export const COURSE_GRADES = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F"] as const;
export type CourseGrade = (typeof COURSE_GRADES)[number];

export const FOLLOW_UP_STATUSES = ["waiting", "asked", "dismissed"] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
/** Mirrors supabase/migrations/0071_about_followups.sql. */
export const FOLLOW_UP_QUESTION_MAX_CHARS = 300;
export const FOLLOW_UP_LIST_LIMIT = 100;

export const ABOUT_TITLE_MAX_CHARS = 200;
export const ABOUT_DETAILS_MAX_CHARS = 2000;
export const COURSE_REFLECTION_MAX_CHARS = 2000;
export const ABOUT_MAX_TASK_LINKS = 50;
export const GPA_MAX = 4;
/** More entries than one person writes; keeps the list read bounded. */
export const ABOUT_LIST_LIMIT = 200;

export const ABOUT_CATEGORY_LABELS: Record<AboutCategory, string> = {
  education: "Education",
  work: "Work",
  // Stored as "plan"; the user knows it as the place for anything else to keep in mind.
  plan: "Miscellaneous",
  personal: "Personal",
  preference: "How to talk to me",
};

export const ABOUT_STATUS_LABELS: Record<AboutStatus, string> = { current: "Now", planned: "Planned", past: "Past" };
