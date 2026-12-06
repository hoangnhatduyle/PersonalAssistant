"use client";

import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { Button } from "@/components/ui/Button";
import { pickPhrase } from "@/lib/assistant/phrasing";
import { formatSlotTime, type StudySlot } from "@/lib/assistant/study-slots";
import { ASSISTANT_NAME } from "@/lib/brand";

const INTRO_TEMPLATES = [
  "{title} needs time and none is set aside. I found room for {count} in your week.",
  "Sir, {title} has no study time yet. These {blocks} would fit around your classes.",
  "I looked at your week for {title}: {count} free before it falls due.",
  "Nothing is planned for {title}. I would put it here.",
];

const dayLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

type Props = {
  slots: readonly StudySlot[];
  booking: boolean;
  onBook: (slots: StudySlot[]) => void;
  onDismiss: () => void;
  /** Today's date, so the same wording holds all day. */
  seedDay: string;
};

/** Arthur's note above the week: what he found room for. Each block is also drawn on the grid; either way, booking is a click. */
export function StudySuggestions({ slots, booking, onBook, onDismiss, seedDay }: Props) {
  if (slots.length === 0) return null;
  const first = slots[0];
  const forFirst = slots.filter((slot) => slot.deadlineId === first.deadlineId).length;
  const intro = pickPhrase(INTRO_TEMPLATES, `${first.deadlineId}:${seedDay}`, {
    title: first.title,
    count: forFirst === 1 ? "one block" : `${forFirst} blocks`,
    blocks: forFirst === 1 ? "block" : "blocks",
  });

  return (
    <div role="note" aria-label={`${ASSISTANT_NAME} suggests`} className="flex items-start gap-3 rounded-control border border-accent-teal/30 bg-accent-teal/5 px-3 py-3">
      <ArthurPortrait size="xs" className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm text-text-primary">{intro}</p>
        <ul className="flex flex-wrap gap-2">
          {slots.map((slot) => (
            <li key={slot.key}>
              <button
                type="button"
                disabled={booking}
                onClick={() => onBook([slot])}
                aria-label={`Book ${slot.title}, ${dayLabel(slot.date)} at ${formatSlotTime(slot.startMinutes)}`}
                className="rounded-control border border-dashed border-accent-teal/60 px-2.5 py-1.5 text-left text-xs text-accent-teal transition-colors hover:bg-accent-teal/15 focus-visible:outline-2 focus-visible:outline-accent-teal disabled:opacity-50"
              >
                <span className="block text-text-primary">{slot.title}</span>
                <span className="font-mono">
                  {dayLabel(slot.date)} · {formatSlotTime(slot.startMinutes)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={booking} onClick={() => onBook([...slots])}>
            {slots.length === 1 ? "Book it" : `Book all ${slots.length}`}
          </Button>
          <Button size="sm" variant="secondary" onClick={onDismiss}>
            Not now
          </Button>
        </div>
      </div>
    </div>
  );
}
