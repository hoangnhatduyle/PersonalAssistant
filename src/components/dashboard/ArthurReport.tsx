"use client";

import { useId, type ReactNode } from "react";

type Props = {
  title: string;
  /** One line of where it stands, shown on the closed tab. */
  summary: string;
  open: boolean;
  onToggle: () => void;
  tone?: "teal" | "indigo";
  /** A short flag beside the title, e.g. "Ready for review". */
  badge?: string;
  /** Something here is waiting for the user, so the folded list should say so. */
  attention?: boolean;
  testId?: string;
  children: ReactNode;
};

const TITLE_TONE = { teal: "text-accent-teal", indigo: "text-accent-indigo" };

/**
 * One of Arthur's reports inside his greeting on Today: a tab in the row, and,
 * when open, its contents across the full width under the row (directly under
 * its own tab where the tabs stack). Meant to sit in ArthurPresence's grid.
 */
export function ArthurReport({ title, summary, open, onToggle, tone = "teal", badge, attention = Boolean(badge), testId, children }: Props) {
  const panelId = useId();

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        data-attention={attention ? "" : undefined}
        aria-controls={open ? panelId : undefined}
        data-testid={testId ? `${testId}-tab` : undefined}
        className={`flex min-w-0 flex-col items-start gap-1.5 rounded-panel border px-4 py-3 text-left transition-colors ${
          open ? "border-accent-teal bg-accent-teal/10" : badge ? "border-status-warn/50 bg-panel hover:border-status-warn" : "border-panel-border bg-panel hover:border-accent-teal/60"
        }`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className={`font-mono text-xs uppercase tracking-wide ${TITLE_TONE[tone]}`}>{title}</span>
          {badge && <span className="rounded-full bg-status-warn/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-status-warn">{badge}</span>}
        </span>
        <span className="text-sm text-text-secondary">{summary}</span>
      </button>
      {open && (
        <section
          id={panelId}
          aria-label={title}
          data-testid={testId}
          className="flex min-w-0 flex-col gap-4 rounded-panel border border-panel-border bg-bg-void/70 p-4 @xl:order-last @xl:col-span-3"
        >
          {children}
        </section>
      )}
    </>
  );
}
