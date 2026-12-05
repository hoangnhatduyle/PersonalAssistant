"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Skeleton } from "@/components/ui/Skeleton";
import { useDismissFollowUp, useFollowUps } from "@/hooks/useFollowUps";
import type { FollowUp } from "@/lib/about/types";

const shortDate = (date: Date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

function describe(followUp: FollowUp): string {
  // ask_after is a calendar day, so it is read as one in the device's zone, never as a UTC instant.
  const state =
    followUp.status === "waiting"
      ? `From ${shortDate(new Date(`${followUp.ask_after}T00:00:00`))}`
      : followUp.status === "asked" && followUp.asked_at
        ? `Asked ${shortDate(new Date(followUp.asked_at))}`
        : "Dismissed";
  return followUp.entry ? `${state} · About: ${followUp.entry.title}` : state;
}

function Rows({ rows, onDismiss, isBusy }: { rows: FollowUp[]; onDismiss?: (id: string) => void; isBusy?: boolean }) {
  return (
    <GlassPanel className="px-4 py-2">
      <ul className="flex flex-col divide-y divide-panel-border">
        {rows.map((followUp) => (
          <li key={followUp.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="break-words text-sm text-text-primary">{followUp.question}</p>
              <p className="mt-1 break-words font-mono text-xs text-text-secondary">{describe(followUp)}</p>
            </div>
            {onDismiss && (
              <Button size="sm" variant="secondary" disabled={isBusy} aria-label={`Dismiss: ${followUp.question}`} onClick={() => onDismiss(followUp.id)}>
                Dismiss
              </Button>
            )}
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}

/** Questions Arthur agreed to ask later. He raises one at most per call. */
export function FollowUpList() {
  const { data, isLoading, isError, refetch } = useFollowUps();
  const dismiss = useDismissFollowUp();

  if (isError) {
    return (
      <div className="flex items-center gap-3">
        <p role="alert" className="text-sm text-status-urgent">Couldn&apos;t load the follow-ups.</p>
        <Button size="sm" variant="secondary" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-48 w-full" />;

  const waiting = data.filter((followUp) => followUp.status === "waiting");
  const earlier = data.filter((followUp) => followUp.status !== "waiting");

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">Things you agreed I would ask about later. I raise one at most on a call, and not if you have something pressing.</p>
      {dismiss.isError && <p role="alert" className="text-sm text-status-urgent">That could not be dismissed. Try again.</p>}
      {waiting.length > 0 ? (
        <Rows rows={waiting} onDismiss={(id) => dismiss.mutate(id)} isBusy={dismiss.isPending} />
      ) : (
        <EmptyState title="Nothing to follow up, sir." description="Tell me on a call about something still to come, and I may offer to ask how it went." />
      )}
      {earlier.length > 0 && (
        <section aria-labelledby="follow-ups-earlier" className="flex flex-col gap-2">
          <h2 id="follow-ups-earlier" className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Earlier</h2>
          <Rows rows={earlier} />
        </section>
      )}
    </div>
  );
}
