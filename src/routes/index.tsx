import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, ShieldAlert, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { toast } from "sonner";

import { DecisionAlertsPanel } from "@/components/DecisionAlertsPanel";
import { TradingViewChart } from "@/components/TradingViewChart";
import { ProviderErrorState } from "@/components/SignalEvidence";
import { DataProvenance } from "@/components/DataProvenance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStorageHydration } from "@/hooks/use-storage-hydration";
import { formatCurrency, formatPct } from "@/lib/format";
import {
  alertsQueryOptions,
  apexQueryKeys,
  calculatePortfolioSummary,
  getApexLedgerService,
  portfolioQueryOptions,
  regimeQueryOptions,
  screenerQueryOptions,
  type MarketRegimeState,
  type TimeframeSignal,
} from "@/services";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Overview — ApexLedger Investment Decision System" },
      {
        name: "description",
        content:
          "S&P 500 Market Regime Engine, 4-stage US equities screening funnel, and concentrated portfolio risk overview.",
      },
      { property: "og:title", content: "Overview — ApexLedger Investment Decision System" },
      {
        property: "og:description",
        content:
          "S&P 500 Market Regime Engine, 4-stage US equities screening funnel, and concentrated portfolio risk overview.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(regimeQueryOptions()),
      context.queryClient.ensureQueryData(screenerQueryOptions()),
      context.queryClient.ensureQueryData(portfolioQueryOptions()),
      context.queryClient.ensureQueryData(alertsQueryOptions()),
    ]);
  },
  errorComponent: ({ error }) => <main className="mx-auto max-w-7xl px-4 py-6"><ProviderErrorState reason={error instanceof Error ? error.message : "Provider failed"} /></main>,
  component: OverviewPage,
});

function TimeframeCard({ signal }: { signal: TimeframeSignal }) {
  const tone =
    signal.bias === "bull" ? "bull" : signal.bias === "bear" ? "bear" : "sideways";
  return (
    <div className="rounded-md border border-border bg-surface p-3.5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="ledger-eyebrow">{signal.timeframe} S&P 500</span>
        <Badge variant={tone}>{signal.bias.toUpperCase()}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <p className="text-muted-foreground">Close</p>
          <p className="num font-semibold text-foreground">{signal.price.toFixed(2)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">50 MA</p>
          <p className="num font-medium text-foreground">{Number.isFinite(signal.ma50) ? signal.ma50.toFixed(2) : "Unavailable"}</p>
        </div>
        <div>
          <p className="text-muted-foreground">200 MA</p>
          <p className="num font-medium text-foreground">{Number.isFinite(signal.ma200) ? signal.ma200.toFixed(2) : "Unavailable"}</p>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        50 MA <span className="font-medium text-foreground">{signal.ma50Slope}</span> · Structure{" "}
        <span className="font-medium text-foreground">{signal.structure.replace(/-/g, " ")}</span>
      </p>
    </div>
  );
}

function OverviewPage() {
  useStorageHydration();
  const queryClient = useQueryClient();
  const { data: regime } = useSuspenseQuery(regimeQueryOptions());
  const { data: screener } = useSuspenseQuery(screenerQueryOptions());
  const { data: portfolio } = useSuspenseQuery(portfolioQueryOptions());
  const { data: decisionAlerts } = useSuspenseQuery(alertsQueryOptions());

  const service = getApexLedgerService();
  const acknowledgeRegimeMutation = useMutation({
    mutationFn: () => service.acknowledgeRegimeChange(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: apexQueryKeys.alerts });
      toast.success("Regime change acknowledged");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not acknowledge alert"),
  });
  const regimeSwitchMutation = useMutation({
    mutationFn: async (next: MarketRegimeState) => {
      if (!service.setSimulatedRegime) return regime;
      return service.setSimulatedRegime(next);
    },
    onSuccess: (nextRegime) => {
      queryClient.setQueryData(apexQueryKeys.regime, nextRegime);
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.info(`Mock regime switched to ${nextRegime.state.toUpperCase()}`);
    },
  });

  const portfolioSummary = calculatePortfolioSummary(portfolio.positions, portfolio.settings);
  const RegimeIcon =
    regime.state === "bull" ? TrendingUp : regime.state === "bear" ? TrendingDown : Minus;
  const regimeVariant =
    regime.state === "bull" ? "bull" : regime.state === "bear" ? "bear" : "sideways";

  const funnelSteps = [
    { step: "Universe", count: screener.funnel.universeTotal, rule: "NYSE + NASDAQ, all caps" },
    { step: "Stage 1 · Liquidity", count: screener.funnel.stage1LiquidityPassed, rule: "UNKNOWN — rule pending decision (D-002)" },
    { step: "Stage 2 · Quality Gate", count: screener.funnel.stage2QualityPassed, rule: "UNKNOWN — rule pending decision (D-002)" },
    { step: "Stage 3 · Technical", count: screener.funnel.stage3TechnicalMatched, rule: "UNKNOWN — rule pending decision (D-001…D-004)" },
    { step: "Stage 4 · Watchlist", count: screener.funnel.stage4WatchlistApproved, rule: "Manual Sublime Discretion" },
  ];

  const topShortlist = screener.candidates.slice(0, 4);

  return (
    <div className="space-y-6">
      <DecisionAlertsPanel
        alerts={decisionAlerts}
        onAcknowledgeRegimeChange={() => acknowledgeRegimeMutation.mutate()}
        isAcknowledging={acknowledgeRegimeMutation.isPending}
      />

      <section className="ledger-panel p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="ledger-eyebrow">Module 1 · {regime.isSimulatedScenario ? "Selected S&P 500 scenario" : "Market Regime Engine (S&P 500)"}</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {regime.headline}
              </h1>
              <Badge variant={regimeVariant} className="gap-1">
                <RegimeIcon className="h-3.5 w-3.5" />
                {regime.state.toUpperCase()}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">{regime.actionDirective}</p>
          </div>

          {service.mode === "mock" && (
            <div className="flex flex-col items-end gap-1.5">
              <span className="ledger-eyebrow">Mock Regime Simulator</span>
              <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                {(["bull", "sideways", "bear"] as const).map((state) => (
                  <Button
                    key={state}
                    type="button"
                    size="sm"
                    variant={regime.state === state ? "default" : "ghost"}
                    className="h-7 px-2.5 text-xs capitalize"
                    onClick={() => regimeSwitchMutation.mutate(state)}
                    disabled={regimeSwitchMutation.isPending}
                  >
                    {state}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <TradingViewChart
              symbol="SPX"
              dailyBars={regime.dailyBars}
              weeklyBars={regime.weeklyBars}
              monthlyBars={regime.monthlyBars}
              metadata={regime.dataMetadata}
              height={310}
            />
          </div>
          <div className="flex flex-col justify-between gap-3">
            <TimeframeCard signal={regime.weekly} />
            <TimeframeCard signal={regime.daily} />
            {regime.state === "sideways" && (
              <div className="flex items-start gap-2 rounded-md border border-sideways/35 bg-sideways-subtle p-3 text-xs text-sideways-foreground">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Stand Aside rule active: preserve capital and avoid new entries until Weekly and
                  Daily align.
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            Module 2 · 4-Stage Screening Funnel
          </h2>
          <Link to="/screener" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Open Screener <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {funnelSteps.map((f) => (
            <div key={f.step} className="ledger-panel p-3.5 space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{f.step}</p>
              <p className="num text-2xl font-bold text-foreground">
                {f.count.toLocaleString("en-US")}
              </p>
              <p className="text-[11px] text-muted-foreground">{f.rule}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <section className="ledger-panel p-5 space-y-3 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              Top Regime-Aligned Candidates
            </h2>
            <Link to="/screener" className="text-xs font-medium text-primary hover:underline">
              Inspect all ({screener.candidates.length})
            </Link>
          </div>
          {regime.state === "sideways" ? (
            <p className="rounded-md bg-sideways-subtle p-4 text-sm text-sideways-foreground">
              New entries halted during Sideways regime. Use the Screener to monitor emerging
              Pre-Breakout bases without committing new risk.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {topShortlist.map((c) => (
                <div key={c.symbol} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="num font-semibold text-foreground">{c.symbol}</span>
                      <Badge variant="outline" className="text-[10px]">
                        Phase: UNKNOWN (D-001…D-004)
                      </Badge>
                      <span className="truncate text-xs text-muted-foreground">{c.name}</span>
                    </div>
                    <p className="num text-xs text-muted-foreground">
                      RS {c.relativeStrength.composite} · 3Y CAGR{" "}
                      {c.fundamentals.revenueCagr3Y.toFixed(1)}% · Vol{" "}
                      {c.technical.volumeRatio.toFixed(2)}x
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="num text-sm font-semibold text-foreground">
                      {formatCurrency(c.price)}
                    </p>
                    <p className={`num text-xs ${c.changePct >= 0 ? "text-bull" : "text-bear"}`}>
                      {formatPct(c.changePct)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="ledger-panel p-5 space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              Module 3 · Portfolio Risk Snapshot
            </h2>
            <Link to="/portfolio" className="text-xs font-medium text-primary hover:underline">
              Manage Portfolio
            </Link>
          </div>
          <DataProvenance metadata={portfolio.dataMetadata} />
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md bg-surface p-3">
              <p className="text-xs text-muted-foreground">Active Slots</p>
              <p className="num text-xl font-bold text-foreground">
                {portfolioSummary.positionCount}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Risk caps: UNKNOWN (D-011)
              </p>
            </div>
            <div className="rounded-md bg-surface p-3">
              <p className="text-xs text-muted-foreground">Open Portfolio Heat</p>
              <p className="num text-xl font-bold text-bear">
                {portfolioSummary.totalOpenRiskPct.toFixed(2)}%
              </p>
              <p className="num text-[11px] text-muted-foreground">
                {formatCurrency(portfolioSummary.totalOpenRiskDollars, 0)} at risk
              </p>
            </div>
            <div className="rounded-md bg-surface p-3">
              <p className="text-xs text-muted-foreground">Unrealized P&L</p>
              <p
                className={`num text-xl font-bold ${portfolioSummary.totalUnrealizedPnl >= 0 ? "text-bull" : "text-bear"}`}
              >
                {formatCurrency(portfolioSummary.totalUnrealizedPnl, 0)}
              </p>
              <p className="text-[11px] text-muted-foreground">Compounding winners</p>
            </div>
            <div className="rounded-md bg-surface p-3">
              <p className="text-xs text-muted-foreground">Account Equity</p>
              <p className="num text-xl font-bold text-foreground">
                {formatCurrency(portfolio.settings.accountEquity, 0)}
              </p>
              <p className="num text-[11px] text-muted-foreground">
                Default {portfolio.settings.defaultRiskPct}% risk/trade
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
