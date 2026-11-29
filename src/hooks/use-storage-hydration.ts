import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { getApexLedgerService } from "@/services";

/**
 * Hydrates browser-persisted mock state only after the active route has mounted
 * and completed React hydration, preventing SSR/client hydration mismatches.
 */
export function useStorageHydration() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const restored = getApexLedgerService().hydrateFromStorage?.();
    if (restored) {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
    }
  }, [queryClient]);
}