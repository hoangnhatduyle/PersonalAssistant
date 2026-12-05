import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { Skeleton } from "@/components/ui/Skeleton";

/** Shown while something the user asked Arthur for is on its way. */
export function ArthurWorking({ line }: { line: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div aria-live="polite" className="flex items-center gap-4 px-1 py-1">
        <ArthurPortrait working />
        <p className="text-sm text-accent-teal">{line}</p>
      </div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
    </div>
  );
}
