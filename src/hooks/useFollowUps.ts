import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FollowUp } from "@/lib/about/types";
import { apiFetch } from "@/lib/http/client";
import { aboutKeys } from "@/lib/query/keys";

export function useFollowUps() {
  // A call may have added or asked one since the tab was last open.
  return useQuery({ queryKey: aboutKeys.followUps(), queryFn: async () => (await apiFetch<FollowUp[]>("/api/about/followups")).data, staleTime: 0 });
}

export function useDismissFollowUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await apiFetch<{ id: string }>(`/api/about/followups/${id}`, { method: "PATCH", body: { status: "dismissed" } })).data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: aboutKeys.followUps() }),
  });
}
