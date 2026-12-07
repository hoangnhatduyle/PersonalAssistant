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
    <nav aria-label="Arthur sections" className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-3xl border border-panel-border bg-panel p-1">
      {TABS.map((tab) => {
        const isActive = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={`whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-xs uppercase tracking-wide transition-colors ${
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
