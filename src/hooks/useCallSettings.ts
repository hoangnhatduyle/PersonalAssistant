import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CallSettings } from "@/lib/arthur-calls/settings";
import { apiFetch } from "@/lib/http/client";

const CALL_SETTINGS_KEY = ["arthur-call-settings"] as const;

export function useCallSettings() {
  return useQuery({
    queryKey: CALL_SETTINGS_KEY,
    queryFn: async () => (await apiFetch<CallSettings>("/api/arthur/calls/settings")).data,
  });
}

export function useSaveCallSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settings: CallSettings) => (await apiFetch<CallSettings>("/api/arthur/calls/settings", { method: "PUT", body: settings })).data,
    onSuccess: (data) => queryClient.setQueryData(CALL_SETTINGS_KEY, data),
  });
}
