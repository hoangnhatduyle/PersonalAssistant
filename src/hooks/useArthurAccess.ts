import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/http/client";
import type { ArthurAccess, ArthurAccessPatch } from "@/lib/assistant/access";

const ARTHUR_ACCESS_KEY = ["arthur-access"] as const;

export function useArthurAccess() {
  return useQuery({
    queryKey: ARTHUR_ACCESS_KEY,
    queryFn: async () => (await apiFetch<ArthurAccess>("/api/arthur/access")).data,
  });
}

export function useUpdateArthurAccess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: ArthurAccessPatch) => (await apiFetch<ArthurAccess>("/api/arthur/access", { method: "PATCH", body: patch })).data,
    onSuccess: (data) => {
      queryClient.setQueryData(ARTHUR_ACCESS_KEY, data);
    },
  });
}
