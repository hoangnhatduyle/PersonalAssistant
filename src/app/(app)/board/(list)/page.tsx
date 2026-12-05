import { WorkloadObservation } from "@/components/arthur/WorkloadObservation";
import { BoardContainer } from "@/components/board/BoardContainer";

export default function BoardPage() {
  return (
    <div className="flex flex-col gap-4">
      <WorkloadObservation />
      <BoardContainer />
    </div>
  );
}
