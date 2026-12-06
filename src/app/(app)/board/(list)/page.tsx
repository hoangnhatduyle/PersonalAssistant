import { WorkloadVerdictLine } from "@/components/arthur/WorkloadVerdictLine";
import { BoardContainer } from "@/components/board/BoardContainer";

export default function BoardPage() {
  return (
    <div className="flex flex-col gap-4">
      <WorkloadVerdictLine />
      <BoardContainer />
    </div>
  );
}
