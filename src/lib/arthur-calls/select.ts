import { eveningHour, type Candidate } from "@/lib/arthur-calls/candidates";
import { CALL_KINDS, type CallSettings } from "@/lib/arthur-calls/settings";
import { partsInZone, todayInZone } from "@/lib/format/zoned-datetime";

export interface CallRecord {
  itemKey: string;
  localDay: string;
  status: "ringing" | "answered" | "declined" | "missed";
  createdAt: string;
}

const CALLS_A_DAY = 1;
const URGENT_EXTRA = 1;
const CALLS_PER_ITEM = 2;
/** After a call nobody answered, only urgent reasons ring again sooner than this. */
const QUIET_AFTER_UNANSWERED_MS = 60 * 60_000;

interface SelectInput {
  candidates: Candidate[];
  interviewTomorrow: boolean;
  /** The user's earlier calls, all days. */
  history: readonly CallRecord[];
  settings: CallSettings;
  now: Date;
  timeZone: string;
}

/** The one call to place now, or null. */
export function selectCall({ candidates, interviewTomorrow, history, settings, now, timeZone }: SelectInput): { candidate: Candidate; slot: number; localDay: string } | null {
  const { hour } = partsInZone(now, timeZone);
  if (!settings.enabled || hour < settings.startHour || hour >= settings.endHour) return null;

  const localDay = todayInZone(timeZone, now);
  const today = history.filter((call) => call.localDay === localDay);
  // Only answered calls use up the day; an ignored one has cost the user nothing.
  const answered = today.filter((call) => call.status === "answered").length;
  if (answered >= CALLS_A_DAY + URGENT_EXTRA) return null;
  const isQuiet = history.some((call) => call.status !== "answered" && now.getTime() - Date.parse(call.createdAt) < QUIET_AFTER_UNANSWERED_MS);

  // Otherwise an afternoon reason would use up the day before the evening interview call.
  const isHoldingForInterview = settings.kinds.interview && interviewTomorrow && hour < eveningHour(settings.endHour);

  const candidate = [...candidates]
    .sort((a, b) => CALL_KINDS.indexOf(a.kind) - CALL_KINDS.indexOf(b.kind))
    .find(
      (next) =>
        settings.kinds[next.kind] &&
        (next.urgent || (answered < CALLS_A_DAY && !isHoldingForInterview && !isQuiet)) &&
        !today.some((call) => call.itemKey === next.itemKey) &&
        history.filter((call) => call.itemKey === next.itemKey).length < CALLS_PER_ITEM,
    );

  return candidate ? { candidate, slot: answered + 1, localDay } : null;
}
