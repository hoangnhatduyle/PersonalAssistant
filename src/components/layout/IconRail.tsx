"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useIsStandalone } from "@/hooks/useIsStandalone";

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  /** Extra path prefixes that should also light up this item (e.g. /board for the merged Workload item). */
  activePrefixes?: string[];
};

type Props = {
  /** Shown in the mobile drawer only — the header hides it below md to avoid crowding. */
  email: string;
  /** Sits at the foot of the panel on desktop (Arthur). */
  footer?: ReactNode;
};

// Small hand-rolled stroke icons (no icon library dependency for a handful of glyphs).
const icons = {
  today: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" />
    </svg>
  ),
  arthur: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <circle cx="12" cy="12" r="9" strokeDasharray="42 6" strokeLinecap="round" />
      <circle cx="12" cy="10" r="2.5" />
      <path d="M7.8 16.4a4.6 4.6 0 0 1 8.4 0" strokeLinecap="round" />
    </svg>
  ),
  courses: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <path d="M4 6a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2z" />
      <path d="M4 6v12a2 2 0 0 0 2 2h11" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 2v4M16 2v4" strokeLinecap="round" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.04 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.56-1.04H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64a1.7 1.7 0 0 0 1.04-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.64a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9a1.7 1.7 0 0 0 1.56 1.04H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z" />
    </svg>
  ),
  library: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <rect x="3" y="4" width="6" height="16" rx="1" />
      <rect x="11" y="4" width="4" height="16" rx="1" />
      <path d="m17.5 5.2 3.4 14.2" strokeLinecap="round" />
    </svg>
  ),
  driving: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 4v3.5M12 16.5V20M4 12h3.5M16.5 12H20" strokeLinecap="round" />
    </svg>
  ),
};

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Today", icon: icons.today },
  { href: "/arthur", label: "Arthur", icon: icons.arthur },
  { href: "/courses", label: "Workload", icon: icons.courses, activePrefixes: ["/board"] },
  { href: "/library", label: "Library", icon: icons.library },
  { href: "/calendar", label: "Calendar", icon: icons.calendar },
  { href: "/settings", label: "Settings", icon: icons.settings },
];

export function IconRail({ email, footer }: Props) {
  const pathname = usePathname();
  const isStandalone = useIsStandalone();
  // The drawer is open only for the pathname it was opened on, so a route change
  // (including a nav-link tap) closes it rather than leaving it over the new page.
  const [openedOnPath, setOpenedOnPath] = useState<string | null>(null);
  const isMobileOpen = openedOnPath === pathname;
  const setIsMobileOpen = (open: boolean) => setOpenedOnPath(open ? pathname : null);

  // Driving Mode renders its own full-screen chrome -- no sidebar there.
  if (pathname.startsWith("/driving")) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsMobileOpen(true)}
        aria-label="Open navigation"
        aria-expanded={isMobileOpen}
        className="fixed left-3 top-3 z-40 flex h-9 w-9 items-center justify-center rounded-control border border-panel-border bg-bg-void-elevated text-text-secondary md:hidden"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
          <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
        </svg>
      </button>

      {isMobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <nav
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col gap-1 overflow-y-auto border-r border-panel-border bg-bg-void-elevated p-3 transition-transform duration-200 ease-out md:sticky md:top-0 md:z-auto md:h-dvh md:w-60 md:shrink-0 md:translate-x-0 md:self-start lg:w-72 ${
          isMobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-2 flex items-center justify-between px-2 md:hidden">
          <span className="text-xs uppercase tracking-wide text-text-eyebrow">Menu</span>
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            aria-label="Close navigation"
            className="flex h-8 w-8 items-center justify-center rounded-control text-text-secondary hover:bg-panel hover:text-text-primary"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="mb-2 flex items-center gap-2 border-b border-panel-border px-2 pb-3 md:hidden">
          <span className="h-2 w-2 shrink-0 rounded-full bg-status-ok" aria-hidden="true" />
          <span className="truncate text-xs uppercase tracking-wide text-text-eyebrow">Signed in as {email}</span>
        </div>
        {NAV_ITEMS.map((item) => {
          // Segment boundary, not a bare prefix — a future sibling route like
          // /courses-archive must not falsely highlight the Workload nav item.
          const matchesPrefix = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
          const isActive = item.href === "/" ? pathname === "/" : matchesPrefix(item.href) || (item.activePrefixes?.some(matchesPrefix) ?? false);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-3 rounded-control px-3 py-2.5 text-sm transition-colors ${
                isActive
                  ? "bg-accent-indigo/15 text-accent-indigo"
                  : "text-text-secondary hover:bg-panel hover:text-text-primary"
              }`}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
        {isStandalone && (
          <Link
            href="/driving"
            className="mt-2 flex items-center gap-3 rounded-control border border-accent-teal/40 bg-accent-teal/10 px-3 py-2.5 text-sm text-accent-teal transition-colors hover:bg-accent-teal/20"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">{icons.driving}</span>
            <span className="truncate">Start Driving Mode</span>
          </Link>
        )}
        {footer}
      </nav>
    </>
  );
}
