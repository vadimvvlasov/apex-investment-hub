import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowUpDown, Download, Eye, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { CandidateDrawer } from "@/components/CandidateDrawer";
import { ProviderErrorState } from "@/components/SignalEvidence";
import { DataProvenance } from "@/components/DataProvenance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useStorageHydration } from "@/hooks/use-storage-hydration";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { downloadTextFile, formatCompactUsd, formatCurrency, formatPct } from "@/lib/format";
import {
  exportCandidatesToCsv,
  exportToJson,
  getApexLedgerService,
  getDefaultCandidateSortDirection,
  PHASE_VERDICT,
  SHORT_SIDE_LABEL,
  regimeQueryOptions,
  screenerQueryOptions,
  sortCandidatesForRegime,
  type CandidateReviewUpdate,
  type Exchange,
  type MarketCapTier,
  type ScreenerFilters,
} from "@/services";

export const Route = createFileRoute("/screener")({
  head: () => ({
    meta: [
      { title: "Screener — ApexLedger Investment Decision System" },
      {
        name: "description",
        content:
          "ApexLedger equity screener with quality filters, relative strength, experimental setups, and Monthly, Weekly and Daily price charts.",
      },
      { property: "og:title", content: "Screener — ApexLedger" },
      {
        property: "og:description",
        content:
          "Screen US equity leaders across liquidity, fundamental quality, multi-period RS, and manual chart filtration.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(regimeQueryOptions()),
      context.queryClient.ensureQueryData(screenerQueryOptions()),
    ]);
  },
  errorComponent: ({ error }) => <main className="mx-auto max-w-7xl px-4 py-6"><ProviderErrorState reason={error instanceof Error ? error.message : "Provider failed"} /></main>,
  component: ScreenerPage,
});

type ScreenerTab = "breakout" | "pre-breakout" | "watchlist" | "all";
type SortKey = NonNullable<ScreenerFilters["sortBy"]>;

function ScreenerPage() {
  useStorageHydration();
  const queryClient = useQueryClient();
  const { data: regime } = useSuspenseQuery(regimeQueryOptions());
  const { data: snapshot } = useSuspenseQuery(screenerQueryOptions());

  const [tab, setTab] = useState<ScreenerTab>("all");
  const [query, setQuery] = useState("");
  const [exchange, setExchange] = useState<Exchange | "all">("all");
  const [capTier, setCapTier] = useState<MarketCapTier | "all">("all");
  const [sortBy, setSortBy] = useState<SortKey>("compositeRs");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(getDefaultCandidateSortDirection(regime.state));
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  useEffect(() => {
    setSortDir(getDefaultCandidateSortDirection(regime.state, sortBy));
  }, [regime.state, sortBy]);

  const reviewMutation = useMutation({
    mutationFn: ({ symbol, update }: { symbol: string; update: CandidateReviewUpdate }) =>
      getApexLedgerService().updateCandidateReview(symbol, update),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["apexledger"] });
      if (updated.reviewStatus === "watchlist") {
        toast.success(`${updated.symbol} saved to Watchlist`);
      } else if (updated.reviewStatus === "dismissed") {
        toast.info(`${updated.symbol} dismissed`);
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to save review");
    },
  });

  const counts = useMemo(() => {
    let breakout = 0;
    let preBreakout = 0;
    let watchlist = 0;
    for (const c of snapshot.candidates) {
      if (c.technical.stage === "breakout") breakout += 1;
      else preBreakout += 1;
      if (c.reviewStatus === "watchlist") watchlist += 1;
    }
    return { breakout, preBreakout, watchlist, all: snapshot.candidates.length };
  }, [snapshot.candidates]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = snapshot.candidates.filter((c) => {
      if (tab === "breakout" && c.technical.stage !== "breakout") return false;
      if (tab === "pre-breakout" && c.technical.stage !== "pre-breakout") return false;
      if (tab === "watchlist" && c.reviewStatus !== "watchlist") return false;
      if (exchange !== "all" && c.exchange !== exchange) return false;
      if (capTier !== "all" && c.marketCapTier !== capTier) return false;
      if (
        q &&
        !c.symbol.toLowerCase().includes(q) &&
        !c.name.toLowerCase().includes(q) &&
        !c.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return sortCandidatesForRegime(list, snapshot.regime, sortBy, sortDir);
  }, [snapshot.candidates, snapshot.regime, tab, exchange, capTier, query, sortBy, sortDir]);

  const selectedCandidate = useMemo(
    () => snapshot.candidates.find((c) => c.symbol === selectedSymbol) ?? null,
    [snapshot.candidates, selectedSymbol],
  );

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(key);
      setSortDir(getDefaultCandidateSortDirection(regime.state, key));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ledger-eyebrow">Module 2 · Multi-Stage Screener & Manual Filtration</p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            US Equities Shortlist
          </h1>
          <p className="text-sm text-muted-foreground">
            NYSE + NASDAQ · Price ≥ $5 · ADDV ≥ $5M · 3Y Rev CAGR ≥ 20% · Flexible Debt · Improving
            Margins & FCF
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadTextFile(
                `apexledger-screener-${tab}.csv`,
                exportCandidatesToCsv(filtered),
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
              downloadTextFile(
                `apexledger-screener-${tab}.json`,
                exportToJson(filtered),
                "application/json",
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </Button>
        </div>
      </div>

      <DataProvenance metadata={snapshot.dataMetadata} />
      {regime.state !== "sideways" && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 ${
            regime.state === "bull"
              ? "border-bull/30 bg-bull-subtle"
              : "border-bear/30 bg-bear-subtle"
          }`}
        >
          <div>
            <p className="text-sm font-semibold text-foreground">
              {regime.state === "bull"
                ? "Bull regime · Long relative-strength leaders"
                : "Bear regime — no new long entries; regime rule pending decision (D-012)"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {regime.state === "bull"
                ? "Only Long candidates are shown. Composite RS ranks the strongest stocks first."
                : "Long candidates stay ranked by strongest Composite RS first, for review only."}
            </p>
          </div>
          <Badge variant={regime.state === "bull" ? "bull" : "bear"} className="num">
            RS HIGH → LOW
          </Badge>
        </div>
      )}

      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Switch id="short-side" checked={false} disabled aria-label={SHORT_SIDE_LABEL} />
        <label htmlFor="short-side">{SHORT_SIDE_LABEL}</label>
      </div>

      {regime.state === "sideways" && (
        <div className="flex items-start gap-3 rounded-lg border border-sideways/35 bg-sideways-subtle p-4 text-sm text-sideways-foreground">
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Sideways / Mixed Market Regime — Stand Aside</p>
            <p className="text-xs opacity-90">
              S&P 500 Weekly and Daily timeframes are mixed. Review charts for watchlist preparation
              only and halt new entries until a Bull or Bear regime confirms.
            </p>
          </div>
        </div>
      )}

      <div className="ledger-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as ScreenerTab)}>
            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="watchlist">Watchlist ({counts.watchlist})</TabsTrigger>
              <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48 sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="Filter ticker or company"
                placeholder="Ticker, company, sector..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>

            <Select value={exchange} onValueChange={(v) => setExchange(v as Exchange | "all")}>
              <SelectTrigger aria-label="Exchange filter" className="h-8 w-28 text-xs">
                <SelectValue placeholder="Exchange" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Exch.</SelectItem>
                <SelectItem value="NYSE">NYSE</SelectItem>
                <SelectItem value="NASDAQ">NASDAQ</SelectItem>
              </SelectContent>
            </Select>

            <Select value={capTier} onValueChange={(v) => setCapTier(v as MarketCapTier | "all")}>
              <SelectTrigger aria-label="Market cap filter" className="h-8 w-32 text-xs">
                <SelectValue placeholder="Market Cap" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Caps</SelectItem>
                <SelectItem value="Large">Large Cap</SelectItem>
                <SelectItem value="Mid">Mid Cap</SelectItem>
                <SelectItem value="Small">Small Cap</SelectItem>
                <SelectItem value="Micro">Micro Cap</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ticker</TableHead>
                <TableHead>Setup</TableHead>
                <TableHead className="text-right">
                  <button type="button" onClick={() => toggleSort("price")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Price <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button type="button" onClick={() => toggleSort("compositeRs")} className="inline-flex items-center gap-1 hover:text-foreground">
                    RS (3/6/12M) <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button type="button" onClick={() => toggleSort("revenueCagr")} className="inline-flex items-center gap-1 hover:text-foreground">
                    3Y CAGR <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button type="button" onClick={() => toggleSort("volumeRatio")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Vol / ADDV <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead>Quality Gate</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Inspect</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-10 text-center text-sm text-muted-foreground">
                    No candidates match the current filters.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((c) => (
                  <TableRow
                    key={c.symbol}
                    className="cursor-pointer"
                    onClick={() => setSelectedSymbol(c.symbol)}
                  >
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="num font-semibold text-foreground">{c.symbol}</span>
                        <Badge variant="subtle" className="text-[10px]">
                          {c.exchange}
                        </Badge>
                      </div>
                      <p className="max-w-[180px] truncate text-xs text-muted-foreground">
                        {c.name} · {c.marketCapTier}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={c.technical.direction === "long" ? "bull" : "bear"}>
                          {c.technical.direction.toUpperCase()}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]" title={PHASE_VERDICT.label}>
                          Phase: UNKNOWN (D-001…D-004)
                        </Badge>
                      </div>
                      <p className="num mt-0.5 text-[11px] text-muted-foreground">
                        Pivot {formatCurrency(c.technical.breakoutLevel)} ·{" "}
                        {c.technical.consolidationDays}d base
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <p className="num font-semibold text-foreground">{formatCurrency(c.price)}</p>
                      <p className={`num text-xs ${c.changePct >= 0 ? "text-bull" : "text-bear"}`}>
                        {formatPct(c.changePct)}
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <p className="num font-semibold text-foreground">
                        {c.relativeStrength.composite}
                      </p>
                      <p className="num text-[11px] text-muted-foreground">
                        {c.relativeStrength.rs3m}/{c.relativeStrength.rs6m}/{c.relativeStrength.rs12m}
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="num font-medium text-bull">
                        {c.fundamentals.revenueCagr3Y.toFixed(1)}%
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <p className="num font-medium text-foreground">
                        {c.technical.volumeRatio.toFixed(2)}x
                      </p>
                      <p className="num text-[11px] text-muted-foreground">
                        {formatCompactUsd(c.avgDailyDollarVolume)}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant="bull">Pass</Badge>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {c.fundamentals.currentlyProfitable ? "Profitable" : "Improving FCF"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          c.reviewStatus === "watchlist"
                            ? "bull"
                            : c.reviewStatus === "dismissed"
                              ? "bear"
                              : "outline"
                        }
                      >
                        {c.reviewStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSymbol(c.symbol);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" /> Review
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <CandidateDrawer
        candidate={selectedCandidate}
        open={selectedCandidate !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSymbol(null);
        }}
        onSaveReview={(symbol, update) => reviewMutation.mutate({ symbol, update })}
        isSaving={reviewMutation.isPending}
      />
    </div>
  );
}