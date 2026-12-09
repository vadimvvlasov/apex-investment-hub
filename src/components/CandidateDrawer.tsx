import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Download, Plus, X, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { TradingViewChart } from "@/components/TradingViewChart";
import { DataProvenance } from "@/components/DataProvenance";
import { downloadTextFile, formatCompactUsd, formatCurrency, formatPct } from "@/lib/format";
import {
  exportCandidatesToCsv,
  exportToJson,
  getCandidateVolumeProfile,
  type CandidateReviewUpdate,
  type ManualChecklistState,
  type StockCandidate,
} from "@/services";

interface CandidateDrawerProps {
  candidate: StockCandidate | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveReview: (symbol: string, update: CandidateReviewUpdate) => void;
  isSaving?: boolean;
}

const CHECKLIST_ITEMS: Array<{ key: keyof ManualChecklistState; label: string; hint: string }> = [
  { key: "weeklyTrendClean", label: "Weekly primary trend clean", hint: "Aligned MAs & clear multi-month trend" },
  { key: "rsLeadershipConfirmed", label: "Multi-period RS leadership", hint: "Strong 3M / 6M / 12M rank vs S&P 500" },
  { key: "tightConsolidationBase", label: "Tight consolidation structure", hint: "Constructive base with contracting volatility" },
  { key: "volumeConfirmation", label: "Volume profile confirmed", hint: "Dry-up in base or >=1.5x breakout spike" },
  { key: "cleanOverheadStructure", label: "Clean chart / minimal overhead clutter", hint: "Clear air for long-term compounding" },
];

export function CandidateDrawer({
  candidate,
  open,
  onOpenChange,
  onSaveReview,
  isSaving = false,
}: CandidateDrawerProps) {
  const navigate = useNavigate();
  const [checklist, setChecklist] = useState<ManualChecklistState | null>(null);
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");

  useEffect(() => {
    if (!candidate) return;
    setChecklist({ ...candidate.checklist });
    setNotes(candidate.notes);
    setTags([...candidate.tags]);
    setNewTag("");
  }, [candidate]);

  if (!candidate) return null;
  const activeChecklist = checklist ?? candidate.checklist;
  const volumeProfile = getCandidateVolumeProfile(candidate);

  const checkedCount = Object.values(activeChecklist).filter(Boolean).length;

  const commit = (reviewStatus = candidate.reviewStatus) => {
    onSaveReview(candidate.symbol, { reviewStatus, checklist: activeChecklist, tags, notes });
  };

  const handleAddTag = () => {
    const trimmed = newTag.trim();
    if (!trimmed || tags.includes(trimmed)) return;
    const next = [...tags, trimmed];
    setTags(next);
    setNewTag("");
    onSaveReview(candidate.symbol, { checklist: activeChecklist, tags: next, notes });
  };

  const handleRemoveTag = (tag: string) => {
    const next = tags.filter((t) => t !== tag);
    setTags(next);
    onSaveReview(candidate.symbol, { checklist: activeChecklist, tags: next, notes });
  };

  const handleSizeInPortfolio = () => {
    onOpenChange(false);
    void navigate({
      to: "/portfolio",
      search: {
        symbol: candidate.symbol,
        name: candidate.name,
        direction: candidate.technical.direction,
        entry: candidate.price,
        stop: candidate.technical.suggestedStopLoss,
      },
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="num text-xl">{candidate.symbol}</SheetTitle>
            <Badge variant="subtle">{candidate.exchange}</Badge>
            <Badge variant={candidate.technical.direction === "long" ? "bull" : "bear"}>
              {candidate.technical.direction.toUpperCase()} ·{" "}
              {candidate.technical.stage === "breakout" ? "BREAKOUT" : "PRE-BREAKOUT"}
            </Badge>
            <Badge
              variant={
                candidate.reviewStatus === "watchlist"
                  ? "bull"
                  : candidate.reviewStatus === "dismissed"
                    ? "bear"
                    : "outline"
              }
            >
              {candidate.reviewStatus.toUpperCase()}
            </Badge>
          </div>
          <SheetDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {candidate.name} · {candidate.sector} ({candidate.marketCapTier} Cap · $
              {candidate.marketCapBillions.toFixed(1)}B)
            </span>
            <span className="num font-semibold text-foreground">
              {formatCurrency(candidate.price)} ({formatPct(candidate.changePct)})
            </span>
          </SheetDescription>
          <DataProvenance metadata={candidate.dataMetadata} />
          <p className="text-xs text-sideways">Experimental setup · breakout and watchlist approval do not confirm 4PS entry</p>
          {candidate.technical.freshSignalEligible === false && <p className="text-xs text-bear">Fresh market signal unavailable · historical setup only</p>}
        </SheetHeader>

        <div className="mt-4 space-y-5 pb-6">
          <TradingViewChart
            symbol={candidate.symbol}
            dailyBars={candidate.dailyBars}
            weeklyBars={candidate.weeklyBars}
            monthlyBars={candidate.monthlyBars}
            metadata={candidate.dataMetadata}
            height={280}
            direction={candidate.technical.direction}
            priceLines={[
              { price: candidate.technical.breakoutLevel, label: "Pivot", tone: "breakout" },
              { price: candidate.technical.suggestedStopLoss, label: "Stop", tone: "stop" },
            ]}
          />

          <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-surface p-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Base volume dry-up</p>
                <p className="num text-base font-semibold text-foreground">
                  {volumeProfile.baseDryUpPct.toFixed(1)}%
                </p>
              </div>
              <Badge variant={volumeProfile.dryUpDetected ? "sideways" : "outline"}>
                {volumeProfile.dryUpDetected ? "DRY-UP DETECTED" : "NOT CONFIRMED"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  {candidate.technical.direction === "long" ? "Breakout" : "Breakdown"} volume spike
                </p>
                <p className="num text-base font-semibold text-foreground">
                  {candidate.technical.volumeRatio.toFixed(2)}x / 1.50x required
                </p>
              </div>
              <Badge variant={volumeProfile.breakoutVolumeConfirmed ? "bull" : "outline"}>
                {volumeProfile.breakoutVolumeConfirmed ? "CONFIRMED" : "WAITING"}
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-surface p-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Composite RS</p>
              <p className="num text-base font-semibold text-foreground">
                {candidate.relativeStrength.composite}
              </p>
              <p className="num text-[11px] text-muted-foreground">
                3M:{candidate.relativeStrength.rs3m} · 6M:{candidate.relativeStrength.rs6m} · 12M:
                {candidate.relativeStrength.rs12m}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">3Y Rev CAGR</p>
              <p className="num text-base font-semibold text-bull">
                {candidate.fundamentals.revenueCagr3Y.toFixed(1)}%
              </p>
              <p className="text-[11px] text-muted-foreground">Gate ≥ 20%</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Volume vs Avg</p>
              <p className="num text-base font-semibold text-foreground">
                {candidate.technical.volumeRatio.toFixed(2)}x
              </p>
              <p className="num text-[11px] text-muted-foreground">
                ADDV {formatCompactUsd(candidate.avgDailyDollarVolume)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Base / Pivot</p>
              <p className="num text-base font-semibold text-foreground">
                {formatCurrency(candidate.technical.breakoutLevel)}
              </p>
              <p className="num text-[11px] text-muted-foreground">
                {candidate.technical.consolidationDays}d base · Stop{" "}
                {formatCurrency(candidate.technical.suggestedStopLoss)}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-border p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Stage 2 · Fundamental Quality Gate
              </h3>
              <Badge variant={candidate.fundamentals.passedQualityGate ? "bull" : "bear"}>
                {candidate.fundamentals.passedQualityGate ? "PASSED" : "FAILED"}
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <div className="rounded bg-surface p-2">
                <span className="text-muted-foreground">Gross Margin: </span>
                <span className="num font-medium text-foreground">
                  {candidate.fundamentals.grossMarginPct.toFixed(1)}%
                </span>
                <span className="ml-1 text-bull">({candidate.fundamentals.grossMarginTrend})</span>
              </div>
              <div className="rounded bg-surface p-2">
                <span className="text-muted-foreground">Op Margin: </span>
                <span className="num font-medium text-foreground">
                  {candidate.fundamentals.operatingMarginPct.toFixed(1)}%
                </span>
                <span className="ml-1 text-bull">({candidate.fundamentals.operatingMarginTrend})</span>
              </div>
              <div className="rounded bg-surface p-2">
                <span className="text-muted-foreground">FCF: </span>
                <span className="num font-medium text-foreground">
                  ${candidate.fundamentals.freeCashFlowMillions}M
                </span>
                <span className="ml-1 text-bull">({candidate.fundamentals.fcfTrend})</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              <strong className="text-foreground">Flexible Debt Check:</strong>{" "}
              {candidate.fundamentals.debt.summary} (Dilution risk:{" "}
              {candidate.fundamentals.debt.dilutionRisk})
            </p>
          </div>

          <div className="rounded-md border border-border p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Stage 4 · Manual Filtration Checklist
              </h3>
              <span className="num text-xs text-muted-foreground">{checkedCount}/5 verified</span>
            </div>
            <div className="space-y-2.5">
              {CHECKLIST_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-2.5 cursor-pointer rounded-md p-1.5 hover:bg-surface"
                >
                  <Checkbox
                    checked={activeChecklist[item.key]}
                    onCheckedChange={(checked) => {
                      const next = { ...activeChecklist, [item.key]: Boolean(checked) };
                      setChecklist(next);
                      onSaveReview(candidate.symbol, { checklist: next, tags, notes });
                    }}
                    className="mt-0.5"
                  />
                  <span className="text-xs leading-snug">
                    <span className="block font-medium text-foreground">{item.label}</span>
                    <span className="text-muted-foreground">{item.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <Badge key={tag} variant="subtle" className="gap-1 pr-1">
                  {tag}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => handleRemoveTag(tag)}
                    className="rounded hover:text-foreground"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="Add custom tag (e.g. Earnings Catalyst)"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleAddTag}>
                <Plus className="h-3.5 w-3.5" /> Add Tag
              </Button>
            </div>
            <Textarea
              aria-label="Discretion notes"
              rows={3}
              placeholder="Record chart structure observations, earnings dates, or invalidation notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => commit(candidate.reviewStatus)}
              className="text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="bull"
                disabled={isSaving}
                onClick={() => commit("watchlist")}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve to Watchlist
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSaving}
                onClick={() => commit("dismissed")}
              >
                <XCircle className="h-3.5 w-3.5" /> Dismiss
              </Button>
              <Button type="button" size="sm" variant="default" onClick={handleSizeInPortfolio}>
                Size & Add to Portfolio
              </Button>
            </div>
            <div className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  downloadTextFile(
                    `${candidate.symbol}-candidate.csv`,
                    exportCandidatesToCsv([candidate]),
                    "text/csv",
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  downloadTextFile(
                    `${candidate.symbol}-candidate.json`,
                    exportToJson(candidate),
                    "application/json",
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> JSON
              </Button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}