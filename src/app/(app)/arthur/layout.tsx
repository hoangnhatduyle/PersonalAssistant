import type { ReactNode } from "react";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { ArthurSectionTabs } from "@/components/arthur/ArthurSectionTabs";
import { ASSISTANT_NAME } from "@/lib/brand";

/** Arthur's own tab: what he knows about the user and what he may do. */
export default function ArthurLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-5 py-2 pl-3">
        <ArthurPortrait size="lg" />
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-text-primary">{ASSISTANT_NAME}</h1>
          <p className="text-sm text-text-secondary">What I know about you, and what I may do, sir.</p>
        </div>
      </header>
      <ArthurSectionTabs />
      {children}
    </div>
  );
}
