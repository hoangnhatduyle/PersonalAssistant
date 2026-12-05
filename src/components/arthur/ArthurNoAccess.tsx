import Link from "next/link";
import { Button } from "@/components/ui/Button";

/** Shown where a report of his would be, when the schedule is switched off under Access. */
export function ArthurNoAccess({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-text-secondary">
        You have not given me access to your schedule, sir.{" "}
        <Link href="/arthur/access" className="text-accent-teal underline underline-offset-2">
          Change access
        </Link>
      </p>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
