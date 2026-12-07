"use client";

import { GlassPanel } from "@/components/ui/GlassPanel";
import { PushNotificationsControl } from "@/components/settings/PushNotificationsControl";

/**
 * How a delivered reminder reaches you outside the app. Push is per device
 * (each browser or phone has to grant its own permission).
 */
export function ReminderNotificationsCard() {
  return (
    <GlassPanel className="flex flex-col gap-3 p-4">
      <p className="font-display text-sm font-medium text-text-primary">Reminder notifications</p>
      <p className="text-xs text-text-secondary">When a reminder is delivered, also reach you by a notification on this device, even when the app is closed.</p>
      <PushNotificationsControl />
    </GlassPanel>
  );
}
