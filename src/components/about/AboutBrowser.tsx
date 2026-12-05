"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AboutContextMeter } from "@/components/about/AboutContextMeter";
import { AboutCoursesPanel } from "@/components/about/AboutCoursesPanel";
import { AboutEntryCard } from "@/components/about/AboutEntryCard";
import { AboutEntryForm } from "@/components/about/AboutEntryForm";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useAboutEntries, useCreateAboutEntry, useDeleteAboutEntry, useUpdateAboutEntry } from "@/hooks/useAboutEntries";
import { ABOUT_CATEGORIES, ABOUT_CATEGORY_LABELS, type AboutCategory, type AboutEntryPayload, type AboutStatus } from "@/lib/about/schemas";
import type { AboutEntry } from "@/lib/about/types";

interface View {
  value: string;
  label: string;
  empty: string;
  shows: (entry: AboutEntry) => boolean;
  /** What a new entry added from this view starts as. */
  adds: { category: AboutCategory; status: AboutStatus };
}

const isMiscellaneous = (entry: AboutEntry) => entry.category === "plan";

const VIEWS: View[] = [
  {
    value: "now",
    label: "Now",
    empty: "Tell Arthur where you are: what you study, where you work, how you like to be spoken to.",
    shows: (entry) => entry.status !== "past" && !isMiscellaneous(entry),
    adds: { category: "education", status: "current" },
  },
  {
    value: "misc",
    label: "Miscellaneous",
    empty: "Anything else you want Arthur to keep in mind.",
    shows: (entry) => entry.status !== "past" && isMiscellaneous(entry),
    adds: { category: "plan", status: "current" },
  },
  {
    value: "past",
    label: "Past",
    empty: "Entries you move to Past are kept as your history.",
    shows: (entry) => entry.status === "past",
    adds: { category: "work", status: "past" },
  },
];

/** The Arthur tab's "About you" section: what the user has written about their own life, for Arthur to know. */
export function AboutBrowser() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const view = VIEWS.find((option) => option.value === searchParams.get("view")) ?? VIEWS[0];
  const { showToast } = useToast();
  const { data, isLoading, isError } = useAboutEntries();
  const createEntry = useCreateAboutEntry();
  const updateEntry = useUpdateAboutEntry();
  const deleteEntry = useDeleteAboutEntry();
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<AboutEntry | null>(null);
  const [deleting, setDeleting] = useState<AboutEntry | null>(null);

  const entries = (data ?? []).filter(view.shows);
  const groups = ABOUT_CATEGORIES.map((category) => ({ category, rows: entries.filter((entry) => entry.category === category) })).filter(
    (group) => group.rows.length > 0,
  );

  /** Runs a save, reporting failure; true when it worked. */
  const attempt = async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    try {
      await action();
      showToast(success, "success");
      return true;
    } catch {
      showToast("That did not save. Please try again.", "error");
      return false;
    }
  };

  const handleCreate = async (values: AboutEntryPayload) => {
    if (await attempt(() => createEntry.mutateAsync(values), "Added")) setIsAdding(false);
  };
  const handleEdit = async (values: AboutEntryPayload) => {
    if (editing && (await attempt(() => updateEntry.mutateAsync({ id: editing.id, patch: values }), "Saved"))) setEditing(null);
  };
  const handleDelete = async () => {
    if (deleting && (await attempt(() => deleteEntry.mutateAsync(deleting.id), "Deleted"))) setDeleting(null);
  };

  return (
    <div className="library-atmosphere flex flex-col gap-5 rounded-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Library</p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-text-primary">About me</h1>
          <p className="mt-1 max-w-prose text-sm text-text-secondary">What Arthur knows about your life. Switch an entry off to keep it to yourself.</p>
        </div>
        <Button onClick={() => setIsAdding(true)}>Add</Button>
      </div>

      <nav aria-label="About me views" className="inline-flex gap-1 self-start rounded-full border border-panel-border bg-panel p-1">
        {VIEWS.map((option) => (
          <Link
            key={option.value}
            href={option.value === VIEWS[0].value ? pathname : `${pathname}?view=${option.value}`}
            replace
            scroll={false}
            aria-current={option.value === view.value ? "page" : undefined}
            className={`rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide transition-colors ${
              option.value === view.value ? "bg-accent-indigo text-white" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {data && <AboutContextMeter entries={data} />}

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : isError ? (
        <p role="alert" className="text-sm text-status-urgent">Could not load About me</p>
      ) : groups.length === 0 ? (
        <EmptyState title="Nothing here yet" description={view.empty} />
      ) : (
        groups.map((group) => (
          <section key={group.category} aria-label={ABOUT_CATEGORY_LABELS[group.category]} className="flex flex-col gap-3">
            <h2 className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">{ABOUT_CATEGORY_LABELS[group.category]}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {group.rows.map((entry) => (
                <AboutEntryCard
                  key={entry.id}
                  entry={entry}
                  onEdit={() => setEditing(entry)}
                  onDelete={() => setDeleting(entry)}
                  onUseChange={(useInAssistant) =>
                    void attempt(
                      () => updateEntry.mutateAsync({ id: entry.id, patch: { use_in_assistant: useInAssistant } }),
                      useInAssistant ? "Arthur can use it" : "Kept from Arthur",
                    )
                  }
                />
              ))}
            </div>
            {group.category === "education" && view.value === "now" && <AboutCoursesPanel />}
          </section>
        ))
      )}

      <Dialog open={isAdding} onClose={() => setIsAdding(false)} title="Add to About me" size="lg">
        <AboutEntryForm defaults={view.adds} onSubmit={handleCreate} onCancel={() => setIsAdding(false)} />
      </Dialog>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title="Edit entry" size="lg">
        {editing && <AboutEntryForm key={editing.id} entry={editing} onSubmit={handleEdit} onCancel={() => setEditing(null)} />}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
        title="Delete this entry?"
        description={`"${deleting?.title ?? ""}" will be removed and Arthur will no longer be given it.`}
        confirmLabel="Delete"
        isConfirming={deleteEntry.isPending}
      />
    </div>
  );
}
