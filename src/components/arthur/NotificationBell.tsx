"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Popover } from "@/components/ui/Popover";
import { useArthurNotices } from "@/hooks/useArthurNotices";

const COUNT_CAP = 99;

/** The header bell: a red count of what Arthur has noticed, and the list behind it. */
export function NotificationBell() {
  const { notices, isShared, dismiss } = useArthurNotices();
  const [isOpen, setIsOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const count = notices.length;

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        aria-label={count > 0 ? `Notifications, ${count} new` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-panel-border bg-bg-void text-text-secondary transition-colors hover:border-panel-border-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-teal"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4">
          <path d="M6 9a6 6 0 1112 0c0 5 2 6.5 2 6.5H4S6 14 6 9zM10 19a2 2 0 004 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {count > 0 && (
          <span data-testid="notification-count" aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white">
            {count > COUNT_CAP ? `${COUNT_CAP}+` : count}
          </span>
        )}
      </button>
      <Popover open={isOpen} onClose={() => setIsOpen(false)} anchorRef={anchorRef} label="Notifications">
        <div className="flex w-80 max-w-full flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display text-sm font-semibold text-text-primary">Notifications</p>
            {count > 0 && (
              <button type="button" onClick={() => dismiss(notices.map((notice) => notice.id))} className="rounded-control px-2 py-1 text-xs text-text-secondary hover:text-text-primary">
                Clear all
              </button>
            )}
          </div>
          {count === 0 ? (
            <p className="py-3 text-sm text-text-secondary">{isShared ? "Nothing needs you, sir." : "You have not given me access to your schedule, sir."}</p>
          ) : (
            <ul className="flex max-h-[60dvh] flex-col divide-y divide-panel-border overflow-y-auto">
              {notices.map((notice) => (
                <li key={notice.id} className="flex items-start gap-2 py-2">
                  <Link href={notice.href} onClick={() => setIsOpen(false)} className="min-w-0 flex-1 rounded-control px-1 py-0.5 hover:bg-panel-border/40">
                    <span className="block break-words text-sm text-text-primary">{notice.title}</span>
                    <span className="mt-0.5 block font-mono text-xs text-text-secondary">{notice.detail}</span>
                  </Link>
                  <button type="button" aria-label={`Dismiss: ${notice.title}`} title="Dismiss for today" onClick={() => dismiss([notice.id])} className="shrink-0 rounded-full p-2 text-text-secondary hover:bg-panel-border/40 hover:text-text-primary">
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-3.5 w-3.5">
                      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Popover>
    </>
  );
}
