import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/http/client";
import { aboutKeys } from "@/lib/query/keys";
import type { AboutEntryPatch, AboutEntryPayload } from "@/lib/about/schemas";
import type { AboutEntry } from "@/lib/about/types";

export function useAboutEntries() {
  return useQuery({
    queryKey: aboutKeys.entries(),
    queryFn: async () => (await apiFetch<AboutEntry[]>("/api/about")).data,
  });
}

function useInvalidatingAbout<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: aboutKeys.all }) });
}

export function useCreateAboutEntry() {
  return useInvalidatingAbout(async (payload: AboutEntryPayload) => (await apiFetch<AboutEntry>("/api/about", { method: "POST", body: payload })).data);
}

export function useUpdateAboutEntry() {
  return useInvalidatingAbout(
    async ({ id, patch }: { id: string; patch: AboutEntryPatch }) => (await apiFetch<AboutEntry>(`/api/about/${id}`, { method: "PATCH", body: patch })).data,
  );
}

export function useDeleteAboutEntry() {
  return useInvalidatingAbout(async (id: string) => (await apiFetch<{ id: string }>(`/api/about/${id}`, { method: "DELETE" })).data);
}
