import type { SupabaseClient } from "@supabase/supabase-js";
import { FOLLOW_UP_LIST_LIMIT } from "@/lib/about/constants";
import type { FollowUpDraft, FollowUpPendingMutation } from "@/lib/about/followup-mutation-schema";
import { AboutTargetUnavailableError } from "@/lib/about/mutations";
import { getAboutEntry } from "@/lib/about/server";
import type { FollowUp } from "@/lib/about/types";
import type { Database } from "@/lib/supabase/types";

type Client = SupabaseClient<Database>;

const SELECT = "id, question, ask_after, status, asked_at, entry_id, entry:about_entries(title, use_in_assistant, deleted_at)";
/** How far down the due list to look for one that may be raised. */
const DUE_SCAN_LIMIT = 20;

type JoinedRow = Omit<FollowUp, "entry"> & { entry_id: string | null; entry: { title: string; use_in_assistant: boolean; deleted_at: string | null } | null };

function toFollowUp({ entry, entry_id, ...row }: JoinedRow): FollowUp {
  void entry_id;
  return { ...row, entry: entry && !entry.deleted_at ? { title: entry.title } : null };
}

/** A follow-up about an entry that is gone or switched off is never raised. */
const mayBeRaised = (row: JoinedRow) => row.entry_id === null || Boolean(row.entry && !row.entry.deleted_at && row.entry.use_in_assistant);

export async function createFollowUp(supabase: Client, userId: string, draft: FollowUpDraft): Promise<FollowUp> {
  const { data, error } = await supabase
    .from("about_followups")
    .insert({ user_id: userId, question: draft.question, ask_after: draft.askAfter, entry_id: draft.entryId })
    .select(SELECT)
    .single();
  if (error) throw new Error(`follow-up could not be saved: ${error.message}`);
  return toFollowUp(data as unknown as JoinedRow);
}

/** Carries out an approved follow-up. Called only after the user's yes. */
export async function executeFollowUpMutation(supabase: Client, userId: string, mutation: FollowUpPendingMutation): Promise<{ summary: string; data: unknown }> {
  const { entryId, question, askAfter } = mutation.payload;
  if (entryId) {
    const entry = await getAboutEntry(supabase, userId, entryId);
    if (!entry || !entry.use_in_assistant) throw new AboutTargetUnavailableError(`about entry ${entryId} is not available`);
  }
  const created = await createFollowUp(supabase, userId, mutation.payload);
  return { summary: `I will ask you from ${askAfter}: "${question}"`, data: created };
}

/** The caller's follow-ups: waiting ones first, soonest first. */
export async function listFollowUps(supabase: Client, userId: string): Promise<FollowUp[]> {
  const base = () => supabase.from("about_followups").select(SELECT).eq("user_id", userId);
  const [waiting, earlier] = await Promise.all([
    base().eq("status", "waiting").order("ask_after").order("created_at").limit(FOLLOW_UP_LIST_LIMIT),
    base().neq("status", "waiting").order("updated_at", { ascending: false }).limit(FOLLOW_UP_LIST_LIMIT),
  ]);
  if (waiting.error) throw waiting.error;
  if (earlier.error) throw earlier.error;
  return ([...(waiting.data ?? []), ...(earlier.data ?? [])] as unknown as JoinedRow[]).map(toFollowUp);
}

/** The one question to raise today (`today` is YYYY-MM-DD in the user's zone), or null. */
export async function dueFollowUp(supabase: Client, userId: string, today: string): Promise<{ id: string; question: string } | null> {
  const { data, error } = await supabase
    .from("about_followups")
    .select(SELECT)
    .eq("user_id", userId)
    .eq("status", "waiting")
    .lte("ask_after", today)
    .order("ask_after")
    .order("created_at")
    .limit(DUE_SCAN_LIMIT);
  if (error) throw error;
  const row = ((data ?? []) as unknown as JoinedRow[]).find(mayBeRaised);
  return row ? { id: row.id, question: row.question } : null;
}

async function closeFollowUp(supabase: Client, userId: string, id: string, change: { status: "asked"; asked_at: string } | { status: "dismissed" }): Promise<boolean> {
  const { data, error } = await supabase.from("about_followups").update(change).eq("id", id).eq("user_id", userId).eq("status", "waiting").select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

export function dismissFollowUp(supabase: Client, userId: string, id: string): Promise<boolean> {
  return closeFollowUp(supabase, userId, id, { status: "dismissed" });
}

/** Only the question currently on offer can be ticked off, so a call cannot work through the list. */
export async function markDueFollowUpAsked(supabase: Client, userId: string, id: string, today: string, now: Date = new Date()): Promise<boolean> {
  const due = await dueFollowUp(supabase, userId, today);
  if (due?.id !== id) return false;
  return closeFollowUp(supabase, userId, id, { status: "asked", asked_at: now.toISOString() });
}
