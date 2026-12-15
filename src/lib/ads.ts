import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/auth/context";
import { api } from "./api";

export function useAdSlot<T>(slot: "web-schedule-banner" | "web-app-text-banner") {
  const { phase, profile, manager } = useSession();
  const userId = profile && manager.peekAccessToken() ? profile.id : null;
  return useQuery({
    queryKey: ["ads", userId, slot],
    enabled: phase !== "loading",
    queryFn: ({ signal }) => {
      const token = userId && manager.snapshot().profile?.id === userId ? manager.peekAccessToken() : undefined;
      return api<T>(`/ads/slots/${slot}`, undefined, {
        signal,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    },
    staleTime: 300_000,
    retry: false,
  });
}
