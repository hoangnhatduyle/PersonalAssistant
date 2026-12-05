import { ProgressBar } from "@/components/ui/ProgressBar";
import { ABOUT_CONTEXT_MAX_CHARS, measureAboutContext } from "@/lib/about/context-budget";
import type { AboutEntry } from "@/lib/about/types";

/** Share of the limit from which the bar warns that room is running out. */
const NEARLY_FULL = 0.85;

const count = (value: number) => value.toLocaleString("en-US");

/** How much of the room for entries sent with every turn and call is in use. */
export function AboutContextMeter({ entries }: { entries: AboutEntry[] }) {
  const { usedChars, titleOnly, leftOut, truncated } = measureAboutContext(entries);
  const share = usedChars / ABOUT_CONTEXT_MAX_CHARS;
  const summary = `${count(usedChars)} of ${count(ABOUT_CONTEXT_MAX_CHARS)} characters`;

  return (
    <div className="flex max-w-xl flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Always sent to Arthur</p>
        <p className="font-mono text-xs text-text-primary">{summary}</p>
      </div>
      <ProgressBar value={share} label={`Always sent to Arthur: ${summary}`} tone={truncated ? "urgent" : share >= NEARLY_FULL ? "warn" : "accent"} />
      <p className="text-xs text-text-secondary">Current and planned entries that are switched on. Past entries are looked up only when needed.</p>
      {truncated && (
        <div role="status" className="flex flex-col gap-0.5 text-xs text-status-urgent">
          <p>Over the limit. Arthur can still look these up, but does not get them every time.</p>
          {titleOnly.length > 0 && <p>Title only: {titleOnly.join(", ")}</p>}
          {leftOut.length > 0 && <p>Not sent: {leftOut.join(", ")}</p>}
        </div>
      )}
    </div>
  );
}
