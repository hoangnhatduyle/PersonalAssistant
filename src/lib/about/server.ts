import type { SupabaseClient } from "@supabase/supabase-js";
import { ABOUT_LIST_LIMIT } from "@/lib/about/constants";
import type { AboutEntryPatch, AboutEntryPayload } from "@/lib/about/schemas";
import type { AboutEntry } from "@/lib/about/types";
import type { Database } from "@/lib/supabase/types";

type Client = SupabaseClient<Database>;
type EntryRow = Database["public"]["Tables"]["about_entries"]["Row"];
type TaskStatus = Database["public"]["Enums"]["task_status"];

const SELECT = "*, about_entry_tasks(task:tasks(id,title,status,deleted_at))";
const CHECK_VIOLATION = "23514";

type JoinedRow = EntryRow & {
  about_entry_tasks: Array<{ task: { id: string; title: string; status: TaskStatus; deleted_at: string | null } | null }>;
};

export type AboutEntryResult =
  | { ok: true; entry: AboutEntry }
  | { ok: false; reason: "not_found" | "unknown_task" | "invalid" };

function toEntry({ about_entry_tasks: links, ...row }: JoinedRow): AboutEntry {
  const tasks = links.flatMap(({ task }) => (task && !task.deleted_at ? [{ id: task.id, title: task.title, status: task.status }] : []));
  return { ...(row as Omit<AboutEntry, "tasks">), tasks };
}

/** The caller's live entries, newest first. */
export async function listAboutEntries(supabase: Client, userId: string): Promise<AboutEntry[]> {
  const { data, error } = await supabase
    .from("about_entries")
    .select(SELECT)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(ABOUT_LIST_LIMIT);
  if (error) throw error;
  return ((data ?? []) as unknown as JoinedRow[]).map(toEntry);
}

export async function getAboutEntry(supabase: Client, userId: string, id: string): Promise<AboutEntry | null> {
  const { data, error } = await supabase.from("about_entries").select(SELECT).eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data ? toEntry(data as unknown as JoinedRow) : null;
}

/** True when every id is a live task of the user's own (never a tracked Person's). */
async function ownsEveryTask(supabase: Client, userId: string, taskIds: readonly string[]): Promise<boolean> {
  if (taskIds.length === 0) return true;
  const { data, error } = await supabase
    .from("tasks")
    .select("id")
    .eq("user_id", userId)
    .is("person_id", null)
    .is("deleted_at", null)
    .in("id", [...taskIds]);
  if (error) throw error;
  return (data ?? []).length === taskIds.length;
}

/** Adds the new links before removing the old ones, so a failure part-way never leaves a plan with none. */
async function replaceTaskLinks(supabase: Client, userId: string, entryId: string, taskIds: readonly string[]): Promise<void> {
  const { data, error } = await supabase.from("about_entry_tasks").select("task_id").eq("entry_id", entryId).eq("user_id", userId);
  if (error) throw error;
  const existing = (data ?? []).map((row) => row.task_id);
  const added = taskIds.filter((id) => !existing.includes(id));
  const removed = existing.filter((id) => !taskIds.includes(id));

  if (added.length > 0) {
    const { error: insertError } = await supabase.from("about_entry_tasks").insert(added.map((task_id) => ({ entry_id: entryId, task_id, user_id: userId })));
    if (insertError) throw insertError;
  }
  if (removed.length > 0) {
    const { error: deleteError } = await supabase.from("about_entry_tasks").delete().eq("entry_id", entryId).eq("user_id", userId).in("task_id", removed);
    if (deleteError) throw deleteError;
  }
}

async function reload(supabase: Client, userId: string, id: string): Promise<AboutEntryResult> {
  const entry = await getAboutEntry(supabase, userId, id);
  return entry ? { ok: true, entry } : { ok: false, reason: "not_found" };
}

export async function createAboutEntry(
  supabase: Client,
  userId: string,
  payload: AboutEntryPayload,
  source: AboutEntry["source"] = "manual",
): Promise<AboutEntryResult> {
  const { task_ids: taskIds, ...fields } = payload;
  const unique = [...new Set(taskIds ?? [])];
  // Checked before the insert, so a bad link leaves no half-made entry behind.
  if (!(await ownsEveryTask(supabase, userId, unique))) return { ok: false, reason: "unknown_task" };

  const { data, error } = await supabase.from("about_entries").insert({ ...fields, source, user_id: userId }).select("id").single();
  if (error?.code === CHECK_VIOLATION) return { ok: false, reason: "invalid" };
  if (error) throw error;
  if (unique.length > 0) await replaceTaskLinks(supabase, userId, data.id, unique);
  return reload(supabase, userId, data.id);
}

export async function updateAboutEntry(supabase: Client, userId: string, id: string, patch: AboutEntryPatch): Promise<AboutEntryResult> {
  if (!(await getAboutEntry(supabase, userId, id))) return { ok: false, reason: "not_found" };

  const { task_ids: taskIds, ...fields } = patch;
  const unique = taskIds ? [...new Set(taskIds)] : null;
  if (unique && !(await ownsEveryTask(supabase, userId, unique))) return { ok: false, reason: "unknown_task" };

  const changes = fields.category && fields.category !== "education" ? { ...fields, gpa: null } : fields;
  if (Object.keys(changes).length > 0) {
    const { error } = await supabase.from("about_entries").update(changes).eq("id", id).eq("user_id", userId);
    if (error?.code === CHECK_VIOLATION) return { ok: false, reason: "invalid" };
    if (error) throw error;
  }
  if (unique) await replaceTaskLinks(supabase, userId, id, unique);
  return reload(supabase, userId, id);
}

/** False when there was no live entry of the caller's to delete. */
export async function softDeleteAboutEntry(supabase: Client, userId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("about_entries")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}
