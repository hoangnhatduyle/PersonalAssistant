"use client";

import Link from "next/link";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { useArthurAccess } from "@/hooks/useArthurAccess";
import { useVerdictDismissals } from "@/hooks/useVerdictDismissals";
import { canRead } from "@/lib/assistant/access";
import type { Verdict } from "@/lib/assistant/verdicts";
import { ASSISTANT_NAME } from "@/lib/brand";

type Props = {
  /** In order of importance. Only the first one not waved off is shown. */
  verdicts: readonly Verdict[];
  className?: string;
};

/**
 * One line from Arthur at the top of a card. It shows nothing when there is
 * nothing to say, when everything has been waved off, or when he may not read
 * the schedule.
 */
export function ArthurVerdictLine({ verdicts, className = "" }: Props) {
  const { data: access } = useArthurAccess();
  const { isDismissed, dismiss } = useVerdictDismissals();
  const open = verdicts.filter((verdict) => !isDismissed(verdict.key));
  const [verdict] = open;
  if (!verdict || !access || !canRead(access, "schedule")) return null;

  return (
    <div role="note" aria-label={`${ASSISTANT_NAME} says`} className={`flex items-start gap-3 rounded-control border border-accent-teal/30 bg-accent-teal/5 px-3 py-2.5 ${className}`}>
      <ArthurPortrait size="xs" className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm text-text-primary">
          {verdict.text}
          {open.length > 1 && <span className="ml-2 font-mono text-xs text-text-secondary">+{open.length - 1} more</span>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {verdict.action && (
            <Link href={verdict.action.href} className="rounded-control border border-accent-indigo bg-accent-indigo px-2.5 py-1 text-xs text-white transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent-teal">
              {verdict.action.label}
            </Link>
          )}
          <button type="button" onClick={() => dismiss(verdict.key)} className="rounded-control px-2 py-1 text-xs text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-teal">
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
