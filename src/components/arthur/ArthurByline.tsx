import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { ASSISTANT_NAME } from "@/lib/brand";

/** Marks a result as Arthur's own report. */
export function ArthurByline() {
  return (
    <p className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-wide text-text-eyebrow">
      <ArthurPortrait size="xs" />
      {ASSISTANT_NAME} reports
    </p>
  );
}
