import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { DataProvenance } from "@/components/DataProvenance";
import { Button } from "@/components/ui/button";
import { formatTimestamp } from "@/lib/format";
import { apexQueryKeys, getApexLedgerService, regimeQueryOptions } from "@/services";

const NAV_ITEMS = [
  { to: "/" as const, label: "Overview" },
  { to: "/screener" as const, label: "Screener" },
  { to: "/portfolio" as const, label: "Portfolio" },
  { to: "/data-health" as const, label: "Data Health" },
];

export function AppHeader() {
  const simulation = getApexLedgerService().mode === "mock";
  const [mounted, setMounted] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const { data: regime } = useQuery({ ...regimeQueryOptions(), enabled: mounted });

  useEffect(() => {
    setMounted(true);
  }, []);

  const scanMutation = useMutation({
    mutationFn: () => getApexLedgerService().triggerEodScan(),
    onSuccess: (result) => {
      queryClient.setQueryData(apexQueryKeys.regime, result.regime);
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.success(simulation ? "Simulation scan completed · prices unchanged" : "Analysis scan completed", {
        description: `S&P 500 regime: ${result.regime.state.toUpperCase()} · ${result.screener.funnel.stage3TechnicalMatched} setups matched`,
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Analysis scan failed");
    },
  });

  const regimeBadge =
    regime?.state === "bull"
      ? { variant: "bull" as const, label: "S&P 500 · BULL", Icon: TrendingUp }
      : regime?.state === "bear"
        ? { variant: "bear" as const, label: "S&P 500 · BEAR", Icon: TrendingDown }
        : { variant: "sideways" as const, label: "S&P 500 · SIDEWAYS", Icon: Minus };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground num">
              AL
            </span>
            <span className="text-base font-semibold tracking-tight text-foreground">
              ApexLedger
            </span>
          </Link>

          <nav aria-label="Main navigation" className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active =
                item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={
                    active
                      ? "rounded-md bg-accent px-2.5 py-1.5 text-sm font-medium text-accent-foreground sm:px-3"
                      : "rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3"
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mounted && regime && (
            <Badge variant={regimeBadge.variant} className="gap-1.5 px-2.5 py-1 num">
              <regimeBadge.Icon className="h-3.5 w-3.5" />
              {regimeBadge.label}
            </Badge>
          )}
          {mounted && regime && (
            <span className="hidden text-xs text-muted-foreground lg:inline num">
              {regime.lastScanAt ? `Scan ${formatTimestamp(regime.lastScanAt)}` : `Data ${formatTimestamp(regime.lastUpdated)}`}
            </span>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => scanMutation.mutate()}
            disabled={scanMutation.isPending}
          >
            <RefreshCw className={scanMutation.isPending ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            {scanMutation.isPending ? "Scanning..." : simulation ? "Run Simulation Scan" : "Run Analysis Scan"}
          </Button>
        </div>
      </div>
      <div className="border-t border-sideways/30 bg-sideways-subtle text-sideways-foreground">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
          <span className="num text-xs font-semibold">{simulation || regime?.dataMetadata?.mode === "mock" ? "SIMULATION · SYNTHETIC DATA" : "EXPERIMENTAL STRATEGY"}</span>
          <span className="text-xs">4PS not validated · not ready for real trading</span>
          {simulation && <span className="text-xs">Market regime is a selected scenario</span>}
          {mounted && <DataProvenance metadata={regime?.dataMetadata} compact />}
        </div>
      </div>
    </header>
  );
}