import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/format";
import {
  calculatePositionSizing,
  type NewPositionInput,
  type TradeDirection,
} from "@/services";

interface PositionSizingCalculatorProps {
  accountEquity: number;
  defaultRiskPct: number;
  prefill?: {
    symbol?: string;
    name?: string;
    direction?: TradeDirection;
    entryPrice?: number;
    stopLoss?: number;
  };
  disabledReason?: string;
  isSubmitting?: boolean;
  onSubmitPosition: (input: NewPositionInput) => void;
}

export function PositionSizingCalculator({
  accountEquity,
  defaultRiskPct,
  prefill,
  disabledReason,
  isSubmitting = false,
  onSubmitPosition,
}: PositionSizingCalculatorProps) {
  const [symbol, setSymbol] = useState(prefill?.symbol ?? "");
  const [name, setName] = useState(prefill?.name ?? "");
  const [direction, setDirection] = useState<TradeDirection>(prefill?.direction ?? "long");
  const [riskPct, setRiskPct] = useState(String(defaultRiskPct));
  const [entryPrice, setEntryPrice] = useState(prefill?.entryPrice ? String(prefill.entryPrice) : "");
  const [stopLoss, setStopLoss] = useState(prefill?.stopLoss ? String(prefill.stopLoss) : "");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (prefill?.symbol) setSymbol(prefill.symbol);
    if (prefill?.name) setName(prefill.name);
    if (prefill?.direction) setDirection(prefill.direction);
    if (prefill?.entryPrice !== undefined) setEntryPrice(String(prefill.entryPrice));
    if (prefill?.stopLoss !== undefined) setStopLoss(String(prefill.stopLoss));
  }, [prefill?.symbol, prefill?.name, prefill?.direction, prefill?.entryPrice, prefill?.stopLoss]);

  useEffect(() => {
    setRiskPct(String(defaultRiskPct));
  }, [defaultRiskPct]);

  const parsedRisk = Number(riskPct);
  const parsedEntry = Number(entryPrice);
  const parsedStop = Number(stopLoss);
  const hasNumbers = entryPrice.trim() !== "" && stopLoss.trim() !== "";

  const sizing = hasNumbers
    ? calculatePositionSizing({
        direction,
        accountEquity,
        riskPct: parsedRisk,
        entryPrice: parsedEntry,
        initialStopLoss: parsedStop,
      })
    : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sizing?.valid || !symbol.trim()) return;
    onSubmitPosition({
      symbol: symbol.trim().toUpperCase(),
      name: name.trim() || symbol.trim().toUpperCase(),
      direction,
      entryPrice: parsedEntry,
      shares: sizing.shares,
      initialStopLoss: parsedStop,
      trailingStop: parsedStop,
      notes: notes.trim(),
    });
    setSymbol("");
    setName("");
    setEntryPrice("");
    setStopLoss("");
    setNotes("");
  };

  return (
    <form onSubmit={handleSubmit} className="ledger-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="ledger-eyebrow">Module 3 · Risk Sizing</p>
          <h2 className="text-base font-semibold text-foreground">Position Sizing Calculator</h2>
        </div>
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
          <Button
            type="button"
            size="sm"
            variant={direction === "long" ? "bull" : "ghost"}
            className="h-7 px-3 text-xs"
            onClick={() => setDirection("long")}
          >
            Long
          </Button>
          <Button
            type="button"
            size="sm"
            variant={direction === "short" ? "bear" : "ghost"}
            className="h-7 px-3 text-xs"
            onClick={() => setDirection("short")}
          >
            Short
          </Button>
        </div>
      </div>

      {disabledReason && (
        <div className="rounded-md border border-sideways/35 bg-sideways-subtle px-3 py-2 text-xs text-sideways-foreground">
          {disabledReason}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1.5">
          <Label htmlFor="calc-symbol">Ticker</Label>
          <Input
            id="calc-symbol"
            placeholder="AXON"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            className="num uppercase"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="calc-name">Company Name</Label>
          <Input
            id="calc-name"
            placeholder="Axon Enterprise"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="calc-entry">Entry Price ($)</Label>
          <Input
            id="calc-entry"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="628.40"
            value={entryPrice}
            onChange={(e) => setEntryPrice(e.target.value)}
            className="num"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="calc-stop">Initial Stop-Loss ($)</Label>
          <Input
            id="calc-stop"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="576.00"
            value={stopLoss}
            onChange={(e) => setStopLoss(e.target.value)}
            className="num"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="calc-risk">Risk per Trade (%)</Label>
          <Input
            id="calc-risk"
            type="number"
            step="0.1"
            min="0.1"
            max="10"
            value={riskPct}
            onChange={(e) => setRiskPct(e.target.value)}
            className="num"
            required
          />
        </div>
      </div>

      {sizing && !sizing.valid && (
        <p role="alert" className="text-xs font-medium text-bear">
          {sizing.error}
        </p>
      )}

      {sizing && sizing.valid && (
        <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-surface p-3 sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Exact Share Count</p>
            <p className="num text-lg font-semibold text-foreground" data-testid="calc-shares">
              {sizing.shares.toLocaleString("en-US")} sh
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Dollar Risk</p>
            <p className="num text-lg font-semibold text-bear" data-testid="calc-dollar-risk">
              {formatCurrency(sizing.dollarRisk)} ({sizing.actualRiskPct}%)
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Position Value</p>
            <p className="num text-lg font-semibold text-foreground">
              {formatCurrency(sizing.positionValue, 0)}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Stop Distance / Weight</p>
            <p className="num text-sm font-medium text-foreground">
              {sizing.stopDistancePct}% stop · {sizing.portfolioWeightPct}% eq
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="subtle" className="num">
            Equity {formatCurrency(accountEquity, 0)}
          </Badge>
          <span>Hybrid exit: hard Initial Stop + dynamic Trailing Stop (no fixed TP cap).</span>
        </div>
        <Button
          type="submit"
          disabled={!sizing?.valid || !symbol.trim() || isSubmitting}
        >
          {isSubmitting ? "Opening..." : "Open Position"}
        </Button>
      </div>
    </form>
  );
}