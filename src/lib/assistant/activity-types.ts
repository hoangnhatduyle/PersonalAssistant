/** Safe to import from the browser. Mirrors the check in supabase/migrations/0070_arthur_activity.sql. */
export const ACTIVITY_KINDS = ["change", "email_check", "briefing", "weekly_review", "call", "voice_fallback"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_SUMMARY_MAX_CHARS = 300;
export const ACTIVITY_PAGE_SIZE = 20;

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  change: "Change",
  email_check: "Email",
  briefing: "Briefing",
  weekly_review: "Weekly review",
  call: "Call",
  voice_fallback: "Backup voice",
};

export interface ActivityRow {
  id: string;
  kind: ActivityKind;
  summary: string;
  created_at: string;
  /** A booking that can still be taken back. */
  undoable: boolean;
  undone: boolean;
}

export interface ActivityResponse {
  rows: ActivityRow[];
  total: number;
  /** Set when the backup voice stood in recently. */
  backupVoiceAt: string | null;
}
