"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { appointmentKeys, deadlineKeys, reminderKeys } from "@/lib/query/keys";
import { ACTIVITY_KIND_LABELS, ACTIVITY_PAGE_SIZE, type ActivityResponse } from "@/lib/assistant/activity-types";
import { formatRelativeTime } from "@/lib/format-relative-time";
import { apiFetch } from "@/lib/http/client";

/** What Arthur has done: approved changes, checks, reports and calls. Read only. */
export function ActivityList() {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const undo = useMutation({
    mutationFn: async (id: string) => (await apiFetch<{ removed: number }>(`/api/arthur/activity/${id}/undo`, { method: "POST" })).data,
    onSuccess: () => {
      for (const queryKey of [["arthur-activity"], appointmentKeys.all, deadlineKeys.all, reminderKeys.all]) queryClient.invalidateQueries({ queryKey });
      showToast("Taken back, sir", "info");
    },
    onError: () => showToast("Could not undo that", "error"),
  });
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["arthur-activity", page],
    queryFn: async () => (await apiFetch<ActivityResponse>(`/api/arthur/activity?page=${page}`)).data,
    placeholderData: keepPreviousData,
    // He may have done something since the tab was last open.
    staleTime: 0,
  });

  if (isError) {
    return (
      <div className="flex items-center gap-3">
        <p role="alert" className="text-sm text-status-urgent">Couldn&apos;t load his activity.</p>
        <Button size="sm" variant="secondary" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">Changes you approved and things I did for you, kept for 90 days. What was said is not recorded here.</p>
      {data.backupVoiceAt && (
        <p className="rounded-panel border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-sm text-text-primary">
          I used my backup voice recently, sir ({formatRelativeTime(new Date(data.backupVoiceAt))}). My usual one was unavailable.
        </p>
      )}
      {data.total === 0 ? (
        <EmptyState title="Nothing yet, sir." description="Approve a change or ask me for a briefing and it will be listed here." />
      ) : (
        <GlassPanel className="flex flex-col gap-3 px-4 py-2">
          <ul className="flex flex-col divide-y divide-panel-border">
            {data.rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="shrink-0 font-mono text-xs uppercase tracking-wide text-accent-teal sm:w-32">{ACTIVITY_KIND_LABELS[row.kind]}</span>
                <span className="min-w-0 flex-1 break-words text-sm text-text-primary">
                  {row.summary}
                  {row.undone && <span className="ml-2 font-mono text-xs text-text-secondary">Undone</span>}
                </span>
                {row.undoable && (
                  <Button size="sm" variant="secondary" disabled={undo.isPending} onClick={() => undo.mutate(row.id)} aria-label={`Undo: ${row.summary}`}>
                    Undo
                  </Button>
                )}
                <time dateTime={row.created_at} title={new Date(row.created_at).toLocaleString()} className="shrink-0 font-mono text-xs text-text-secondary">
                  {formatRelativeTime(new Date(row.created_at))}
                </time>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            totalPages={Math.ceil(data.total / ACTIVITY_PAGE_SIZE)}
            total={data.total}
            rangeStart={(page - 1) * ACTIVITY_PAGE_SIZE + 1}
            rangeEnd={Math.min(page * ACTIVITY_PAGE_SIZE, data.total)}
            onPageChange={setPage}
            itemLabel="entries"
          />
        </GlassPanel>
      )}
    </div>
  );
}
