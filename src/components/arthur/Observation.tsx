"use client";

import Link from "next/link";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { useArthurAccess } from "@/hooks/useArthurAccess";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { canRead } from "@/lib/assistant/access";
import type { Observation as Found } from "@/lib/assistant/observations";
import { localDateKey } from "@/lib/local-date-key";

function DismissibleLine({ observation }: { observation: Found }) {
  const [dismissedOn, setDismissedOn] = useLocalStorage<string>(`arthur-observation-dismissed:${observation.id}`, "");
  const today = localDateKey(new Date());
  if (dismissedOn === today) return null;

  return (
    <aside aria-label="Arthur noticed" className="flex items-center gap-3 rounded-panel border border-accent-teal/30 bg-accent-teal/5 py-2 pl-3 pr-2">
      <ArthurPortrait size="sm" className="arthur-portrait-snug shrink-0" />
      <p className="min-w-0 flex-1 break-words text-sm text-text-primary">
        {observation.href ? (
          <Link href={observation.href} className="underline decoration-accent-teal/40 underline-offset-4 hover:decoration-accent-teal">
            {observation.text}
          </Link>
        ) : (
          observation.text
        )}
      </p>
      <button
        type="button"
        aria-label="Dismiss for today"
        title="Dismiss for today"
        onClick={() => setDismissedOn(today)}
        className="shrink-0 rounded-full p-2 text-text-secondary hover:bg-panel-border/40 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-teal"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4">
          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
        </svg>
      </button>
    </aside>
  );
}

/** One line from Arthur, from plain rules. Quiet while his access to the schedule is off or not yet known. */
export function Observation({ observation }: { observation: Found | null }) {
  const { data: access } = useArthurAccess();
  if (!observation || !access || !canRead(access, "schedule")) return null;
  return <DismissibleLine key={observation.id} observation={observation} />;
}
