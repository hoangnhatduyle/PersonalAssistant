"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/arthur/about", label: "About you" },
  { href: "/arthur/access", label: "Access" },
  { href: "/arthur/activity", label: "Activity" },
  { href: "/arthur/follow-ups", label: "Follow-ups" },
  { href: "/arthur/calls", label: "Calls" },
];

/** Section switcher for the Arthur tab. */
export function ArthurSectionTabs() {
  const pathname = usePathname();

  return (
    <nav aria-label="Arthur sections" className="inline-flex max-w-full flex-nowrap gap-0 self-start overflow-x-auto rounded-full min-[360px]:gap-0.5 sm:gap-1 border border-panel-border bg-panel p-1">
      {TABS.map((tab) => {
        const isActive = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-full px-[3px] py-1 font-mono text-[10px] uppercase transition-colors min-[360px]:px-1.5 min-[360px]:text-[11px] sm:px-2.5 sm:text-xs sm:tracking-wide ${
              isActive ? "bg-accent-indigo text-white" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
