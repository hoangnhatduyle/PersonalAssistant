"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useIsStandalone } from "@/hooks/useIsStandalone";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * Shown once per app launch on installed touch devices (this component's own
 * useState resets on every full reload, which is exactly "ask every launch" --
 * no persistence, no other component reads this state, so no Context/Provider
 * is needed). A desktop install is also standalone, so the pointer check is
 * what keeps laptops out, including touchscreen ones (primary pointer is fine).
 */
export function DrivingModePrompt() {
  const router = useRouter();
  const isStandalone = useIsStandalone();
  const isTouchDevice = useMediaQuery("(pointer: coarse)");
  const [dismissed, setDismissed] = useState(false);

  return (
    <Dialog
      open={isStandalone && isTouchDevice && !dismissed}
      onClose={() => setDismissed(true)}
      title="Are you driving?"
    >
      <div className="flex flex-col gap-5">
        <p className="text-base text-text-secondary">
          Switch to Driving Mode for bigger text, bigger buttons, and a simplified queue you can page through at a
          glance.
        </p>
        <div className="flex flex-col gap-3">
          <Button
            variant="primary"
            className="w-full py-6 text-xl"
            onClick={() => {
              setDismissed(true);
              router.push("/driving");
            }}
          >
            Yes, I&apos;m driving
          </Button>
          <Button variant="secondary" className="w-full py-6 text-xl" onClick={() => setDismissed(true)}>
            No
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
