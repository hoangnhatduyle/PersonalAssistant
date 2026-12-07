"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { usePushSubscription } from "@/hooks/usePushSubscription";
import { apiFetch } from "@/lib/http/client";

/** Arthur's calls. For now only the test ring, to see how a device behaves. */
export function CallSettings() {
  const push = usePushSubscription();
  const { showToast } = useToast();
  const [isUrgent, setUrgent] = useState(false);
  const [isSending, setSending] = useState(false);

  const fail = (error: unknown) => showToast(error instanceof Error ? error.message : "That did not work.", "error");

  const ring = async () => {
    setSending(true);
    try {
      await apiFetch("/api/arthur/calls/test", { method: "POST", body: { urgent: isUrgent } });
      showToast("Calling in 10 seconds. Lock your phone now.", "info");
    } catch (error) {
      fail(error);
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-labelledby="calls-heading" className="flex max-w-xl flex-col gap-4 rounded-panel border border-panel-border bg-panel p-5">
      <div>
        <h2 id="calls-heading" className="font-display text-lg font-semibold text-text-primary">
          Test a call
        </h2>
        <p className="text-sm text-text-secondary">Rings every device you have turned notifications on for. Free unless you answer.</p>
      </div>
      {push.status === "off" && (
        <Button variant="secondary" className="self-start" isLoading={push.busy} onClick={() => void push.enable().catch(fail)}>
          Turn on notifications here
        </Button>
      )}
      {push.status !== "on" && push.status !== "off" && push.status !== "loading" && (
        <p className="text-sm text-status-warn">This device cannot receive notifications yet. See Settings. On iPhone, open Arthur from the Home Screen.</p>
      )}
      <label className="flex items-start gap-3 text-sm text-text-primary">
        <input type="checkbox" className="mt-1" checked={isUrgent} onChange={(event) => setUrgent(event.target.checked)} />
        <span>
          Urgent call
          <span className="block text-text-secondary">8 alerts and the urgent ringtone, instead of 5.</span>
        </span>
      </label>
      <Button className="self-start" isLoading={isSending} onClick={ring}>
        Ring me now
      </Button>
    </section>
  );
}
