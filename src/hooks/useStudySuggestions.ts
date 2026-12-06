"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { useArthurAccess } from "@/hooks/useArthurAccess";
import { useCreateAppointment } from "@/hooks/useAppointments";
import { useUserTimezone } from "@/hooks/useUserTimezone";
import { useVerdictDismissals } from "@/hooks/useVerdictDismissals";
import { canPropose } from "@/lib/assistant/access";
import { suggestStudySlots, type SlotSources, type StudySlot } from "@/lib/assistant/study-slots";
import { apiFetch } from "@/lib/http/client";
import { appointmentKeys, deadlineKeys, reminderKeys } from "@/lib/query/keys";
import { formatMinutesAsClock } from "@/lib/format/clock";

type Sources = Omit<SlotSources, "now" | "timeZone">;

const ACTIVITY_KEY = ["arthur-activity"] as const;

/**
 * The study blocks Arthur would suggest for the week on screen, and the ways to
 * take them up. They exist only while Calendar is open, only when he may
 * propose changes to the schedule, and not once waved off. Booking is always a click.
 */
export function useStudySuggestions({ deadlines, appointments, days }: Sources) {
  const { data: access } = useArthurAccess();
  const timeZone = useUserTimezone();
  const { isDismissed, dismiss } = useVerdictDismissals();
  const create = useCreateAppointment();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [booking, setBooking] = useState(false);

  const found = useMemo(() => suggestStudySlots({ deadlines, appointments, days, now: new Date(), timeZone }), [deadlines, appointments, days, timeZone]);
  const dismissKey = `study:${[...new Set(found.map((slot) => slot.deadlineId))].sort().join(",")}`;
  const slots = access && canPropose(access, "schedule") && !isDismissed(dismissKey) ? found : [];

  const refreshAfterUndo = () => {
    for (const key of [appointmentKeys.all, deadlineKeys.all, reminderKeys.all, ACTIVITY_KEY]) queryClient.invalidateQueries({ queryKey: key });
  };

  const undo = async (activityId: string) => {
    try {
      await apiFetch(`/api/arthur/activity/${activityId}/undo`, { method: "POST" });
      refreshAfterUndo();
      showToast("Taken back, sir", "info");
    } catch {
      showToast("Could not undo that. Try the Activity tab.", "error");
    }
  };

  /** Notes the booking for the Activity tab. Failing here must not undo or hide what was booked. */
  const record = async (ids: string[]): Promise<string | null> => {
    try {
      const { data } = await apiFetch<{ id: string }>("/api/arthur/activity/bookings", { method: "POST", body: { appointment_ids: ids } });
      queryClient.invalidateQueries({ queryKey: ACTIVITY_KEY });
      return data.id;
    } catch {
      return null;
    }
  };

  const book = async (chosen: StudySlot[]) => {
    setBooking(true);
    const madeIds: string[] = [];
    try {
      for (const slot of chosen) {
        const made = await create.mutateAsync({ title: `Study: ${slot.title}`, date: slot.date, time: formatMinutesAsClock(slot.startMinutes), duration_minutes: slot.durationMinutes, deadline_id: slot.deadlineId });
        madeIds.push(made.id);
      }
    } catch {
      showToast(madeIds.length > 0 ? `Booked ${madeIds.length} of ${chosen.length}, then hit a snag` : "Could not book that, sir", "error");
    }
    if (madeIds.length === chosen.length) {
      const activityId = await record(madeIds);
      const message = chosen.length === 1 ? "Session booked" : `${chosen.length} sessions booked`;
      showToast(message, "success", activityId ? { label: "Undo", onClick: () => void undo(activityId) } : undefined);
    } else if (madeIds.length > 0) {
      await record(madeIds);
    }
    setBooking(false);
  };

  return { slots, booking, book, dismiss: () => dismiss(dismissKey) };
}
