"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useIsInCall } from "@/components/assistant/RealtimeCallProvider";
import { takePendingCall } from "@/lib/arthur-calls/pending";

/** The worker may still be writing when the app comes forward. */
const SECOND_LOOK_MS = 800;

/**
 * Takes an open app to the call screen: when an alert is tapped (the service
 * worker asks, since loading the page again would cut off a call), and when the
 * app comes forward while a call is ringing. During a call it does nothing.
 */
export function IncomingCallListener() {
  const router = useRouter();
  const pathname = usePathname();
  const inCall = useIsInCall();

  useEffect(() => {
    if (inCall) return;
    const open = (url: string) => router.push(url);

    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const url = await takePendingCall();
      if (url && pathname !== "/incoming-call") open(url);
    };
    let timer: ReturnType<typeof setTimeout>;
    const comeForward = () => {
      void look();
      clearTimeout(timer);
      timer = setTimeout(() => void look(), SECOND_LOOK_MS);
    };

    const onMessage = (event: MessageEvent) => {
      const { type, url } = (event.data ?? {}) as { type?: unknown; url?: unknown };
      if (type === "incoming-call" && typeof url === "string" && url.startsWith("/incoming-call?")) open(url);
    };

    comeForward();
    document.addEventListener("visibilitychange", comeForward);
    window.addEventListener("pageshow", comeForward);
    window.addEventListener("focus", comeForward);
    const worker = navigator.serviceWorker;
    worker?.addEventListener("message", onMessage);
    // addEventListener alone does not release messages queued before it.
    worker?.startMessages?.();

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", comeForward);
      window.removeEventListener("pageshow", comeForward);
      window.removeEventListener("focus", comeForward);
      worker?.removeEventListener("message", onMessage);
    };
  }, [router, pathname, inCall]);

  return null;
}
