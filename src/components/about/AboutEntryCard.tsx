"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Switch } from "@/components/ui/Switch";
import { formatDateKeyForDisplay } from "@/lib/format/date-key";
import type { AboutEntry } from "@/lib/about/types";

type Props = {
  entry: AboutEntry;
  onEdit: () => void;
  onDelete: () => void;
  onUseChange: (useInAssistant: boolean) => void;
};

function describeDates({ status, start_date: start, end_date: end }: AboutEntry): string {
  const from = start ? `Since ${formatDateKeyForDisplay(start)}` : "";
  if (!end) return from;
  const until = `${status === "planned" ? "Target" : "Until"} ${formatDateKeyForDisplay(end)}`;
  return [from, until].filter(Boolean).join(" · ");
}

export function AboutEntryCard({ entry, onEdit, onDelete, onUseChange }: Props) {
  const dates = describeDates(entry);
  return (
    <GlassPanel className={`flex flex-col gap-3 p-4 ${entry.use_in_assistant ? "" : "border-dashed"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words font-display text-base font-medium text-text-primary">{entry.title}</h3>
        {entry.status === "planned" && <Badge>Planned</Badge>}
        {entry.source === "assistant" && <Badge>Added by Arthur</Badge>}
      </div>
      {(dates || entry.gpa !== null) && (
        <p className="flex flex-wrap gap-x-3 font-mono text-xs text-text-secondary">
          {dates && <span>{dates}</span>}
          {entry.gpa !== null && <span>{`GPA ${entry.gpa.toFixed(2)}`}</span>}
        </p>
      )}
      {entry.details && <p className="whitespace-pre-wrap break-words text-sm text-text-secondary">{entry.details}</p>}
      {entry.tasks.length > 0 && (
        <ul aria-label={`Tasks for ${entry.title}`} className="flex flex-col gap-1">
          {entry.tasks.map((task) => (
            <li key={task.id} className="flex items-baseline justify-between gap-2 text-xs">
              <Link href={`/board/${task.id}`} className="truncate text-accent-indigo hover:underline">
                {task.title}
              </Link>
              <span className="shrink-0 font-mono uppercase text-text-secondary">{task.status}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-panel-border pt-3">
        <Switch label="Arthur can use this" checked={entry.use_in_assistant} onCheckedChange={onUseChange} />
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${entry.title}`}>
            Edit
          </Button>
          <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`Delete ${entry.title}`}>
            Delete
          </Button>
        </div>
      </div>
    </GlassPanel>
  );
}
