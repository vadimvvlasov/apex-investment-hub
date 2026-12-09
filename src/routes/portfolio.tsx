import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Check, Download, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { DecisionAlertsPanel } from "@/components/DecisionAlertsPanel";
import { DataProvenance } from "@/components/DataProvenance";
import { PositionSizingCalculator } from "@/components/PositionSizingCalculator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStorageHydration } from "@/hooks/use-storage-hydration";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadTextFile, formatCurrency, formatPct } from "@/lib/format";
import {
  alertsQueryOptions,
  calculatePortfolioSummary,
  calculatePositionMetrics,
  exportPositionsToCsv,
  exportToJson,
  getApexLedgerService,
  portfolioQueryOptions,
  regimeQueryOptions,
  type NewPositionInput,
  type PortfolioPosition,
  type TradeDirection,
} from "@/services";

interface PortfolioSearch {
  symbol?: string;
  name?: string;
  direction?: TradeDirection;
  entry?: number;
  stop?: number;
}

function parsePortfolioSearch(raw: Record<string, unknown>): PortfolioSearch {
  const out: PortfolioSearch = {};
  if (typeof raw["symbol"] === "string" && raw["symbol"].trim()) {
    out.symbol = raw["symbol"].trim().toUpperCase();
  }
  if (typeof raw["name"] === "string" && raw["name"].trim()) {
    out.name = raw["name"].trim();
  }
  if (raw["direction"] === "long" || raw["direction"] === "short") {
    out.direction = raw["direction"];
  }
  const entryNum = Number(raw["entry"]);
  if (Number.isFinite(entryNum) && entryNum > 0) out.entry = entryNum;
  const stopNum = Number(raw["stop"]);
  if (Number.isFinite(stopNum) && stopNum > 0) out.stop = stopNum;
  return out;
}

export const Route = createFileRoute("/portfolio")({
  validateSearch: parsePortfolioSearch,
  head: () => ({
    meta: [
      { title: "Portfolio & Risk — ApexLedger Investment Decision System" },
      {
        name: "description",
        content:
          "Concentrated 5–10 position portfolio tracker, 1% fixed-risk Position Sizing Calculator, Initial & Trailing Stop management, and open portfolio heat.",
      },
      { property: "og:title", content: "Portfolio & Risk — ApexLedger" },
      {
        property: "og:description",
        content:
          "Size equity positions with fixed % risk, trail stops to compound winners, and monitor total portfolio heat.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(regimeQueryOptions()),
      context.queryClient.ensureQueryData(portfolioQueryOptions()),
      context.queryClient.ensureQueryData(alertsQueryOptions()),
    ]);
  },
  component: PortfolioPage,
});

function PositionRow({
  position,
  accountEquity,
  onUpdateTrailingStop,
  onClosePosition,
}: {
  position: PortfolioPosition;
  accountEquity: number;
  onUpdateTrailingStop: (id: string, trailingStop: number) => void;
  onClosePosition: (id: string) => void;
}) {
  const [draftStop, setDraftStop] = useState(String(position.trailingStop));
  const metrics = calculatePositionMetrics(position, accountEquity);
  const dirty = Number(draftStop) !== position.trailingStop;

  const saveStop = () => {
    const val = Number(draftStop);
    if (!Number.isFinite(val) || val <= 0) {
      toast.error("Trailing stop must be greater than $0.");
      return;
    }
    onUpdateTrailingStop(position.id, val);
  };

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          <span className="num font-semibold text-foreground">{position.symbol}</span>
          <Badge variant={position.direction === "long" ? "bull" : "bear"}>
            {position.direction.toUpperCase()}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {position.name} · {position.entryDate}
        </p>
      </TableCell>
      <TableCell className="text-right num">
        <p className="font-medium text-foreground">{position.shares.toLocaleString("en-US")}</p>
        <p className="text-xs text-muted-foreground">{formatCurrency(metrics.positionValue, 0)}</p>
      </TableCell>
      <TableCell className="text-right num">
        <p className="font-medium text-foreground">{formatCurrency(position.currentPrice)}</p>
        <p className="text-xs text-muted-foreground">In {formatCurrency(position.entryPrice)}</p>
        <DataProvenance metadata={position.dataMetadata} compact />
      </TableCell>
      <TableCell className="text-right num text-muted-foreground">
        {formatCurrency(position.initialStopLoss)}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1.5">
          <Input
            aria-label={`Trailing stop for ${position.symbol}`}
            type="number"
            step="0.01"
            min="0.01"
            value={draftStop}
            onChange={(e) => setDraftStop(e.target.value)}
            className="num h-8 w-24 text-right text-xs"
          />
          <Button
            type="button"
            size="icon"
            variant={dirty ? "default" : "ghost"}
            aria-label={`Save trailing stop for ${position.symbol}`}
            className="h-8 w-8"
            disabled={!dirty}
            onClick={saveStop}
          >
            <Check className="h-3.5 w-3.5" />
          </Button>
        </div>
      </TableCell>
      <TableCell className="text-right num">
        {metrics.profitLocked ? (
          <Badge variant="bull" className="gap-1">
            <ShieldCheck className="h-3 w-3" /> Risk Free
          </Badge>
        ) : (
          <div>
            <p className="font-medium text-bear">{formatCurrency(metrics.openRiskDollars, 0)}</p>
            <p className="text-xs text-muted-foreground">{metrics.openRiskPct.toFixed(2)}%</p>
          </div>
        )}
      </TableCell>
      <TableCell className="text-right num">
        <p className={`font-semibold ${metrics.unrealizedPnl >= 0 ? "text-bull" : "text-bear"}`}>
          {formatCurrency(metrics.unrealizedPnl, 0)}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatPct(metrics.unrealizedPnlPct)} · {metrics.rMultiple >= 0 ? "+" : ""}
          {metrics.rMultiple.toFixed(2)}R
        </p>
      </TableCell>
      <TableCell className="text-right">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Close ${position.symbol} position`}
          onClick={() => onClosePosition(position.id)}
        >
          <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-bear" />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function PortfolioPage() {
  useStorageHydration();
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const { data: regime } = useSuspenseQuery(regimeQueryOptions());
  const { data: portfolio } = useSuspenseQuery(portfolioQueryOptions());
  const { data: decisionAlerts } = useSuspenseQuery(alertsQueryOptions());

  const acknowledgeRegimeMutation = useMutation({
    mutationFn: () => getApexLedgerService().acknowledgeRegimeChange(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger", "alerts"] });
      toast.success("Regime change acknowledged");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not acknowledge alert"),
  });

  const [equityInput, setEquityInput] = useState(String(portfolio.settings.accountEquity));
  const [riskInput, setRiskInput] = useState(String(portfolio.settings.defaultRiskPct));

  const settingsMutation = useMutation({
    mutationFn: (payload: { accountEquity: number; defaultRiskPct: number }) =>
      getApexLedgerService().updateAccountSettings(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.success("Account risk parameters updated");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed"),
  });

  const addMutation = useMutation({
    mutationFn: (input: NewPositionInput) => getApexLedgerService().addPosition(input),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.success(`Opened ${created.direction.toUpperCase()} ${created.symbol} (${created.shares} sh)`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not add position"),
  });

  const stopMutation = useMutation({
    mutationFn: ({ id, trailingStop }: { id: string; trailingStop: number }) =>
      getApexLedgerService().updateTrailingStop(id, trailingStop),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.success(`${updated.symbol} trailing stop updated to ${formatCurrency(updated.trailingStop)}`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not update stop"),
  });

  const closeMutation = useMutation({
    mutationFn: (id: string) => getApexLedgerService().closePosition(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      toast.info("Position closed and removed from active ledger");
    },
  });

  const summary = calculatePortfolioSummary(portfolio.positions, portfolio.settings);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const eq = Number(equityInput);
    const rk = Number(riskInput);
    if (!Number.isFinite(eq) || eq <= 0) {
      toast.error("Account equity must be greater than $0.");
      return;
    }
    if (!Number.isFinite(rk) || rk <= 0 || rk > 10) {
      toast.error("Default risk % must be between 0.1% and 10%.");
      return;
    }
    settingsMutation.mutate({ accountEquity: eq, defaultRiskPct: rk });
  };

  const prefill =
    search.symbol !== undefined
      ? {
          symbol: search.symbol,
          ...(search.name !== undefined ? { name: search.name } : {}),
          ...(search.direction !== undefined ? { direction: search.direction } : {}),
          ...(search.entry !== undefined ? { entryPrice: search.entry } : {}),
          ...(search.stop !== undefined ? { stopLoss: search.stop } : {}),
        }
      : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ledger-eyebrow">Module 3 · Portfolio & Risk Management</p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Concentrated Risk Ledger
          </h1>
          <p className="text-sm text-muted-foreground">
            Target 5–10 high-conviction positions · Fixed % risk sizing · Hybrid Initial + Trailing
            Stop exits
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadTextFile(
                "apexledger-portfolio.csv",
                exportPositionsToCsv(portfolio.positions, portfolio.settings.accountEquity),
                "text/csv",
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadTextFile("apexledger-portfolio.json", exportToJson(portfolio), "application/json")
            }
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </Button>
        </div>
      </div>

      <DecisionAlertsPanel
        alerts={decisionAlerts}
        onAcknowledgeRegimeChange={() => acknowledgeRegimeMutation.mutate()}
        isAcknowledging={acknowledgeRegimeMutation.isPending}
      />

      <DataProvenance metadata={portfolio.dataMetadata} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="ledger-panel p-4">
          <p className="text-xs text-muted-foreground">Active Positions (Target 5–10)</p>
          <div className="mt-1 flex items-baseline justify-between">
            <p className="num text-2xl font-bold text-foreground">
              {summary.positionCount} / {portfolio.settings.targetMaxPositions}
            </p>
            <Badge
              variant={
                summary.concentrationStatus === "over"
                  ? "bear"
                  : summary.concentrationStatus === "optimal"
                    ? "bull"
                    : "subtle"
              }
            >
              {summary.concentrationStatus === "over"
                ? "Over-Diversified"
                : summary.concentrationStatus === "optimal"
                  ? "Optimal Focus"
                  : "Building"}
            </Badge>
          </div>
          <p className="num mt-1 text-xs text-muted-foreground">
            Gross exposure {formatCurrency(summary.totalExposure, 0)}
          </p>
        </div>

        <div className="ledger-panel p-4">
          <p className="text-xs text-muted-foreground">Total Open Risk (Heat)</p>
          <p className="num mt-1 text-2xl font-bold text-bear">
            {formatCurrency(summary.totalOpenRiskDollars, 0)}
          </p>
          <p className="num mt-1 text-xs text-muted-foreground">
            {summary.totalOpenRiskPct.toFixed(2)}% of total equity at risk
          </p>
        </div>

        <div className="ledger-panel p-4">
          <p className="text-xs text-muted-foreground">Unrealized P&L</p>
          <p
            className={`num mt-1 text-2xl font-bold ${summary.totalUnrealizedPnl >= 0 ? "text-bull" : "text-bear"}`}
          >
            {formatCurrency(summary.totalUnrealizedPnl, 0)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Uncapped trend-following upside
          </p>
        </div>

        <form onSubmit={handleSaveSettings} className="ledger-panel p-4 space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Account Equity & Default Risk</p>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Label htmlFor="acct-equity" className="text-[11px] text-muted-foreground">
                Equity ($)
              </Label>
              <Input
                id="acct-equity"
                type="number"
                min="100"
                step="100"
                value={equityInput}
                onChange={(e) => setEquityInput(e.target.value)}
                className="num h-8 text-xs"
              />
            </div>
            <div className="w-20">
              <Label htmlFor="acct-risk" className="text-[11px] text-muted-foreground">
                Risk %
              </Label>
              <Input
                id="acct-risk"
                type="number"
                min="0.1"
                max="10"
                step="0.1"
                value={riskInput}
                onChange={(e) => setRiskInput(e.target.value)}
                className="num h-8 text-xs"
              />
            </div>
            <Button type="submit" size="sm" variant="outline" className="h-8">
              Save
            </Button>
          </div>
        </form>
      </div>

      <PositionSizingCalculator
        accountEquity={portfolio.settings.accountEquity}
        defaultRiskPct={portfolio.settings.defaultRiskPct}
        {...(prefill ? { prefill } : {})}
        {...(regime.state === "sideways"
          ? {
              disabledReason:
                "Caution: S&P 500 is in a Sideways / Mixed regime. The Blueprint recommends standing aside until trend alignment returns.",
            }
          : {})}
        isSubmitting={addMutation.isPending}
        onSubmitPosition={(input) => addMutation.mutate(input)}
      />

      <section className="ledger-panel p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            Active Positions ({portfolio.positions.length})
          </h2>
          <span className="text-xs text-muted-foreground">
            Raise trailing stops as trends mature to reduce open portfolio heat to $0.
          </span>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Position</TableHead>
                <TableHead className="text-right">Shares / Value</TableHead>
                <TableHead className="text-right">Current / Entry</TableHead>
                <TableHead className="text-right">Initial Stop</TableHead>
                <TableHead className="text-right">Trailing Stop</TableHead>
                <TableHead className="text-right">Open Risk</TableHead>
                <TableHead className="text-right">Unrealized P&L / R</TableHead>
                <TableHead className="text-right">Close</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {portfolio.positions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                    No open positions. Use the Position Sizing Calculator above or pick a candidate
                    from the Screener.
                  </TableCell>
                </TableRow>
              ) : (
                portfolio.positions.map((pos) => (
                  <PositionRow
                    key={pos.id}
                    position={pos}
                    accountEquity={portfolio.settings.accountEquity}
                    onUpdateTrailingStop={(id, trailingStop) =>
                      stopMutation.mutate({ id, trailingStop })
                    }
                    onClosePosition={(id) => closeMutation.mutate(id)}
                  />
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}