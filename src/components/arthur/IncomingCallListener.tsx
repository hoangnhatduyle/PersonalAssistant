"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useIsInCall } from "@/components/assistant/RealtimeCallProvider";

/**
 * A call alert tapped while the app is already open. The service worker asks
 * the page to move instead of loading it again, which would cut off a call in
 * progress; during a call the tap only brings the app forward.
 */
export function IncomingCallListener() {
  const router = useRouter();
  const inCall = useIsInCall();

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      const { type, url } = (event.data ?? {}) as { type?: unknown; url?: unknown };
      if (type !== "incoming-call" || typeof url !== "string" || !url.startsWith("/incoming-call?") || inCall) return;
      router.push(url);
    };
    worker.addEventListener("message", onMessage);
    // addEventListener alone does not release messages queued before it.
    worker.startMessages?.();
    return () => worker.removeEventListener("message", onMessage);
  }, [router, inCall]);

  return null;
}
