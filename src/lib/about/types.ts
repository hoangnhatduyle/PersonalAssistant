import type { FollowUpStatus } from "@/lib/about/constants";
import type { AboutCategory, AboutStatus } from "@/lib/about/constants";
import type { Database } from "@/lib/supabase/types";

type EntryRow = Database["public"]["Tables"]["about_entries"]["Row"];

export interface AboutTaskLink {
  id: string;
  title: string;
  status: Database["public"]["Enums"]["task_status"];
}

// The generator types CHECK-backed columns as plain strings; narrowed here.
export type AboutEntry = Omit<EntryRow, "category" | "status" | "source"> & {
  category: AboutCategory;
  status: AboutStatus;
  source: "manual" | "assistant";
  tasks: AboutTaskLink[];
};

/** A question Arthur agreed to ask later. */
export interface FollowUp {
  id: string;
  question: string;
  /** YYYY-MM-DD: not raised before this day. */
  ask_after: string;
  status: FollowUpStatus;
  asked_at: string | null;
  /** The About you entry it is about, while that entry still exists. */
  entry: { title: string } | null;
}
