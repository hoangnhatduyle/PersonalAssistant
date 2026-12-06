"use client";

import { PIXELS_PER_MINUTE } from "@/lib/calendar/layout-day-events";
import { formatSlotTime, type StudySlot } from "@/lib/assistant/study-slots";

type Props = {
  slot: StudySlot;
  windowStart: number;
  disabled: boolean;
  onBook: (slot: StudySlot) => void;
};

/** A block Arthur suggests, drawn where it would sit. Dashed because it does not exist yet; a click books it. */
export function StudyGhostBlock({ slot, windowStart, disabled, onBook }: Props) {
  return (
    <button
      type="button"
      data-testid="study-ghost"
      disabled={disabled}
      onClick={() => onBook(slot)}
      aria-label={`Book ${slot.title} at ${formatSlotTime(slot.startMinutes)}`}
      className="absolute inset-x-1 z-10 flex flex-col items-start gap-0.5 overflow-hidden rounded-control border-[1.5px] border-dashed border-accent-teal bg-accent-teal/10 px-2 py-1 text-left text-accent-teal transition-colors hover:bg-accent-teal/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-teal disabled:opacity-50"
      style={{ top: (slot.startMinutes - windowStart) * PIXELS_PER_MINUTE, height: slot.durationMinutes * PIXELS_PER_MINUTE }}
    >
      <span className="w-full truncate text-xs font-medium">Study: {slot.title}</span>
      <span className="font-mono text-[10px]">{formatSlotTime(slot.startMinutes)} · Arthur suggests</span>
    </button>
  );
}
