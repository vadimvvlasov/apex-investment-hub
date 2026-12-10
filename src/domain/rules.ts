import type {
  AccountSettings,
  CandidateStage,
  DebtProfile,
  DecisionAlert,
  Exchange,
  FundamentalProfile,
  MarketRegimeSnapshot,
  MarketRegimeState,
  OhlcvBar,
  PortfolioPosition,
  PositionComputedMetrics,
  PositionSizingInput,
  PositionSizingResult,
  ScreenerFilters,
  StockCandidate,
  TimeframeSignal,
  VolumeProfile,
  TradeDirection,
} from "./types";
import { unknownVerdict } from "./verdicts";

export const STAGE1_MIN_PRICE = 5;
export const STAGE1_MIN_ADDV = 5_000_000;
export const STAGE2_MIN_REVENUE_CAGR = 20;
export const BREAKOUT_MIN_VOLUME_RATIO = 1.5; // legacy prototype gate for detectSetupStage; not a 4PS rule
export const DEFAULT_RISK_PCT = 1.0;
export const TARGET_MIN_POSITIONS = 5;
export const TARGET_MAX_POSITIONS = 10;

export function evaluateTimeframeBias(signal: Omit<TimeframeSignal, "bias">): MarketRegimeState {
  const aboveMa50 = signal.price > signal.ma50;
  const aboveMa200 = signal.price > signal.ma200;
  const bullishStack = signal.ma50 > signal.ma200;

  if (
    aboveMa50 &&
    aboveMa200 &&
    bullishStack &&
    signal.ma50Slope === "rising" &&
    signal.structure === "higher-highs-lows"
  ) {
    return "bull";
  }

  const belowMa50 = signal.price < signal.ma50;
  const belowMa200 = signal.price < signal.ma200;
  const bearishStack = signal.ma50 < signal.ma200;

  if (
    belowMa50 &&
    belowMa200 &&
    bearishStack &&
    signal.ma50Slope === "falling" &&
    signal.structure === "lower-highs-lows"
  ) {
    return "bear";
  }

  return "sideways";
}

export function classifyMarketRegime(
  weekly: TimeframeSignal,
  daily: TimeframeSignal,
): {
  state: MarketRegimeState;
  headline: string;
  actionDirective: string;
  allowedDirection: TradeDirection | "none";
} {
  if (weekly.bias === "bull" && daily.bias === "bull") {
    return {
      state: "bull",
      headline: "Bull Regime — High-Probability Long Environment",
      actionDirective: "Search for Long breakout and pre-breakout setups in Relative Strength leaders.",
      allowedDirection: "long",
    };
  }

  if (weekly.bias === "bear" && daily.bias === "bear") {
    return {
      state: "bear",
      headline: "Bear regime — no new long entries; regime rule pending decision (D-012)",
      actionDirective: "Short side is not approved (D-013). Long candidates stay ranked by strongest RS for review only.",
      allowedDirection: "none",
    };
  }

  return {
    state: "sideways",
    headline: "Sideways / Mixed Regime — Low-Probability Environment",
    actionDirective: "Stand aside to protect capital. Halt new entries until Weekly and Daily align.",
    allowedDirection: "none",
  };
}

export function passesStage1Liquidity(input: {
  exchange: string;
  price: number;
  avgDailyDollarVolume: number;
}): boolean {
  const validExchange: Exchange[] = ["NYSE", "NASDAQ"];
  return (
    validExchange.includes(input.exchange as Exchange) &&
    input.price >= STAGE1_MIN_PRICE &&
    input.avgDailyDollarVolume >= STAGE1_MIN_ADDV
  );
}

export function evaluateFlexibleDebt(debt: Omit<DebtProfile, "passed" | "summary">): boolean {
  if (debt.profitable) {
    const coverageOk = (debt.interestCoverage ?? 0) >= 3;
    const leverageOk = (debt.netDebtToEbitda ?? Infinity) <= 3.5;
    return coverageOk && leverageOk && debt.dilutionRisk !== "high";
  }
  const runwayOk = (debt.cashRunwayMonths ?? 0) >= 18;
  return runwayOk && debt.dilutionRisk !== "high";
}

export function passesStage2QualityGate(f: FundamentalProfile): boolean {
  if (f.revenueCagr3Y < STAGE2_MIN_REVENUE_CAGR) return false;
  if (!f.debt.passed) return false;

  const marginImproving =
    f.grossMarginTrend !== "deteriorating" &&
    f.operatingMarginTrend === "improving";
  const fcfImproving = f.fcfTrend === "improving";

  return marginImproving && fcfImproving;
}

export function computeCompositeRS(rs3m: number, rs6m: number, rs12m: number): number {
  const weighted = rs3m * 0.4 + rs6m * 0.35 + rs12m * 0.25;
  return Math.max(1, Math.min(99, Math.round(weighted)));
}

export function getDefaultCandidateSortDirection(
  regime: MarketRegimeState,
  sortBy: NonNullable<ScreenerFilters["sortBy"]> = "compositeRs",
): "asc" | "desc" {
  // Short side is off (D-013): every regime keeps the long ranking, strongest first.
  void regime;
  void sortBy;
  return "desc";
}

export function sortCandidatesForRegime(
  candidates: StockCandidate[],
  regime: MarketRegimeState,
  sortBy: NonNullable<ScreenerFilters["sortBy"]> = "compositeRs",
  sortDir: "asc" | "desc" = getDefaultCandidateSortDirection(regime, sortBy),
): StockCandidate[] {
  const mul = sortDir === "asc" ? 1 : -1;

  return [...candidates].sort((a, b) => {
    switch (sortBy) {
      case "revenueCagr":
        return (a.fundamentals.revenueCagr3Y - b.fundamentals.revenueCagr3Y) * mul;
      case "volumeRatio":
        return (a.technical.volumeRatio - b.technical.volumeRatio) * mul;
      case "price":
        return (a.price - b.price) * mul;
      case "changePct":
        return (a.changePct - b.changePct) * mul;
      case "compositeRs":
      default:
        return (a.relativeStrength.composite - b.relativeStrength.composite) * mul;
    }
  });
}

function averageVolume(bars: OhlcvBar[]): number {
  if (bars.length === 0) return 0;
  return bars.reduce((sum, bar) => sum + bar.volume, 0) / bars.length;
}

export function analyzeVolumeProfile(
  bars: OhlcvBar[],
  stage: CandidateStage,
  currentVolumeRatio: number,
): VolumeProfile {
  const baseEnd = Math.max(0, bars.length - (stage === "breakout" ? 2 : 0));
  const baseStart = Math.max(0, baseEnd - 5);
  const referenceStart = Math.max(0, baseStart - 20);
  const baseAverage = averageVolume(bars.slice(baseStart, baseEnd));
  const referenceAverage = averageVolume(bars.slice(referenceStart, baseStart));
  const rawDryUpPct =
    referenceAverage > 0 ? Math.max(0, (1 - baseAverage / referenceAverage) * 100) : 0;

  // Raw measurements only: the dry-up and breakout volume rules are undecided (D-003).
  void stage;
  return {
    baseDryUpPct: Number(rawDryUpPct.toFixed(1)),
    currentVolumeRatio: Number(currentVolumeRatio.toFixed(2)),
    dryUpVerdict: unknownVerdict("D-003"),
    breakoutVerdict: unknownVerdict("D-003"),
  };
}

export function getCandidateVolumeProfile(candidate: StockCandidate): VolumeProfile {
  return (
    candidate.technical.volumeProfile ??
    analyzeVolumeProfile(
      candidate.dailyBars,
      candidate.technical.stage,
      candidate.technical.volumeRatio,
    )
  );
}

export function buildDecisionAlerts(
  regime: MarketRegimeSnapshot,
  positions: PortfolioPosition[],
  previousRegimeState: MarketRegimeState | null = null,
  regimeChangedAt: string | null = null,
): DecisionAlert[] {
  const alerts: DecisionAlert[] = [];

  for (const position of positions) {
    const distancePct = position.trailingStop > 0
      ? Number((((position.currentPrice - position.trailingStop) / position.trailingStop) * 100).toFixed(2))
      : 0;
    alerts.push({
      id: `trailing-stop-${position.id}`,
      type: "trailing-stop-unknown",
      severity: "warning",
      title: `${position.symbol} trailing stop — ${unknownVerdict("D-009").label}`,
      description: `Measured: price $${position.currentPrice.toFixed(2)}, trailing stop $${position.trailingStop.toFixed(2)}, distance ${distancePct.toFixed(2)}%. Exit rule is not decided, so no violation verdict is issued.`,
      symbol: position.symbol,
      actionLabel: "Review position",
      actionHref: "/portfolio",
      acknowledgeable: false,
      verdict: unknownVerdict("D-009"),
    });
  }

  if (previousRegimeState && previousRegimeState !== regime.state) {
    alerts.push({
      id: "regime-change",
      type: "regime-shifting",
      severity: "warning",
      title: `Market regime changed: ${previousRegimeState.toUpperCase()} → ${regime.state.toUpperCase()}`,
      description: `The EOD regime changed${regimeChangedAt ? ` at ${regimeChangedAt}` : ""}. Revalidate open positions and new ${regime.allowedDirection === "none" ? "entry restrictions" : `${regime.allowedDirection} setups`}.`,
      actionLabel: "Review screener",
      actionHref: "/screener",
      acknowledgeable: true,
    });
  }

  if (regime.state === "sideways" || regime.weekly.bias !== regime.daily.bias) {
    alerts.push({
      id: "regime-mixed",
      type: "regime-shifting",
      severity: "warning",
      title: "Weekly and Daily regime signals conflict",
      description: `Weekly is ${regime.weekly.bias.toUpperCase()} while Daily is ${regime.daily.bias.toUpperCase()}. Stand aside from new entries until both timeframes align.`,
      actionLabel: "Review regime",
      actionHref: "/screener",
      acknowledgeable: false,
    });
  }

  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));
}

export function detectSetupStage(params: {
  direction: TradeDirection;
  price: number;
  breakoutLevel: number;
  volumeRatio: number;
}): CandidateStage {
  const crossed =
    params.direction === "long"
      ? params.price >= params.breakoutLevel
      : params.price <= params.breakoutLevel;
  if (crossed && params.volumeRatio >= BREAKOUT_MIN_VOLUME_RATIO) {
    return "breakout";
  }
  return "pre-breakout";
}

export function calculatePositionSizing(input: PositionSizingInput): PositionSizingResult {
  const invalid = (error: string): PositionSizingResult => ({
    valid: false,
    error,
    shares: 0,
    riskPerShare: 0,
    stopDistancePct: 0,
    dollarRisk: 0,
    actualRiskPct: 0,
    positionValue: 0,
    portfolioWeightPct: 0,
  });

  if (!Number.isFinite(input.accountEquity) || input.accountEquity <= 0) {
    return invalid("Account equity must be greater than $0.");
  }
  if (!Number.isFinite(input.riskPct) || input.riskPct <= 0 || input.riskPct > 10) {
    return invalid("Risk per trade must be between 0.1% and 10%.");
  }
  if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
    return invalid("Entry price must be greater than $0.");
  }
  if (!Number.isFinite(input.initialStopLoss) || input.initialStopLoss <= 0) {
    return invalid("Initial stop-loss must be greater than $0.");
  }

  const riskPerShare =
    input.direction === "long"
      ? input.entryPrice - input.initialStopLoss
      : input.initialStopLoss - input.entryPrice;

  if (riskPerShare <= 0) {
    return invalid(
      input.direction === "long"
        ? "For a Long position, initial stop-loss must be below entry price."
        : "For a Short position, initial stop-loss must be above entry price.",
    );
  }

  const targetDollarRisk = input.accountEquity * (input.riskPct / 100);
  const shares = Math.floor(targetDollarRisk / riskPerShare);

  if (shares < 1) {
    return invalid("Stop distance is too wide for 1 share within your risk budget.");
  }

  const dollarRisk = Number((shares * riskPerShare).toFixed(2));
  const positionValue = Number((shares * input.entryPrice).toFixed(2));
  const actualRiskPct = Number(((dollarRisk / input.accountEquity) * 100).toFixed(2));
  const portfolioWeightPct = Number(((positionValue / input.accountEquity) * 100).toFixed(2));
  const stopDistancePct = Number(((riskPerShare / input.entryPrice) * 100).toFixed(2));

  return {
    valid: true,
    shares,
    riskPerShare: Number(riskPerShare.toFixed(2)),
    stopDistancePct,
    dollarRisk,
    actualRiskPct,
    positionValue,
    portfolioWeightPct,
  };
}

export function calculatePositionMetrics(
  position: PortfolioPosition,
  accountEquity: number,
): PositionComputedMetrics {
  const sign = position.direction === "long" ? 1 : -1;
  const positionValue = Number((position.shares * position.currentPrice).toFixed(2));
  const unrealizedPnl = Number(
    ((position.currentPrice - position.entryPrice) * sign * position.shares).toFixed(2),
  );
  const costBasis = position.entryPrice * position.shares;
  const unrealizedPnlPct = costBasis > 0 ? Number(((unrealizedPnl / costBasis) * 100).toFixed(2)) : 0;

  // Effective stop is the tighter of initial stop-loss and trailing stop
  const effectiveStop =
    position.direction === "long"
      ? Math.max(position.initialStopLoss, position.trailingStop)
      : Math.min(position.initialStopLoss, position.trailingStop);

  const rawRiskPerShare = (position.entryPrice - effectiveStop) * sign;
  const profitLocked = rawRiskPerShare <= 0;
  const openRiskDollars = profitLocked
    ? 0
    : Number((rawRiskPerShare * position.shares).toFixed(2));
  const openRiskPct =
    accountEquity > 0 ? Number(((openRiskDollars / accountEquity) * 100).toFixed(2)) : 0;

  const initialRiskPerShare = Math.abs(position.entryPrice - position.initialStopLoss);
  const rMultiple =
    initialRiskPerShare > 0
      ? Number((((position.currentPrice - position.entryPrice) * sign) / initialRiskPerShare).toFixed(2))
      : 0;

  return {
    positionValue,
    unrealizedPnl,
    unrealizedPnlPct,
    effectiveStop,
    openRiskDollars,
    openRiskPct,
    rMultiple,
    profitLocked,
  };
}

export function calculatePortfolioSummary(
  positions: PortfolioPosition[],
  settings: AccountSettings,
): {
  positionCount: number;
  totalExposure: number;
  totalUnrealizedPnl: number;
  totalOpenRiskDollars: number;
  totalOpenRiskPct: number;
  concentrationStatus: "under" | "optimal" | "over";
} {
  let totalExposure = 0;
  let totalUnrealizedPnl = 0;
  let totalOpenRiskDollars = 0;

  for (const pos of positions) {
    const m = calculatePositionMetrics(pos, settings.accountEquity);
    totalExposure += m.positionValue;
    totalUnrealizedPnl += m.unrealizedPnl;
    totalOpenRiskDollars += m.openRiskDollars;
  }

  const totalOpenRiskPct =
    settings.accountEquity > 0
      ? Number(((totalOpenRiskDollars / settings.accountEquity) * 100).toFixed(2))
      : 0;

  let concentrationStatus: "under" | "optimal" | "over" = "optimal";
  if (positions.length < settings.targetMinPositions) concentrationStatus = "under";
  if (positions.length > settings.targetMaxPositions) concentrationStatus = "over";

  return {
    positionCount: positions.length,
    totalExposure: Number(totalExposure.toFixed(2)),
    totalUnrealizedPnl: Number(totalUnrealizedPnl.toFixed(2)),
    totalOpenRiskDollars: Number(totalOpenRiskDollars.toFixed(2)),
    totalOpenRiskPct,
    concentrationStatus,
  };
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCandidatesToCsv(candidates: StockCandidate[]): string {
  const headers = [
    "Symbol",
    "Name",
    "Exchange",
    "Cap Tier",
    "Price",
    "ADDV ($)",
    "Direction",
    "Stage",
    "Composite RS",
    "RS 3M",
    "RS 6M",
    "RS 12M",
    "3Y Rev CAGR (%)",
    "Volume Ratio",
    "Breakout Level",
    "Suggested Stop",
    "Review Status",
    "Tags",
  ];

  const rows = candidates.map((c) =>
    [
      c.symbol,
      c.name,
      c.exchange,
      c.marketCapTier,
      c.price.toFixed(2),
      Math.round(c.avgDailyDollarVolume),
      c.technical.direction,
      c.technical.stage,
      c.relativeStrength.composite,
      c.relativeStrength.rs3m,
      c.relativeStrength.rs6m,
      c.relativeStrength.rs12m,
      c.fundamentals.revenueCagr3Y.toFixed(1),
      c.technical.volumeRatio.toFixed(2),
      c.technical.breakoutLevel.toFixed(2),
      c.technical.suggestedStopLoss.toFixed(2),
      c.reviewStatus,
      c.tags.join("; "),
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [headers.join(","), ...rows].join("\n");
}

export function exportPositionsToCsv(positions: PortfolioPosition[], accountEquity: number): string {
  const headers = [
    "Symbol",
    "Name",
    "Direction",
    "Entry Date",
    "Shares",
    "Entry Price",
    "Current Price",
    "Initial Stop",
    "Trailing Stop",
    "Open Risk ($)",
    "Open Risk (%)",
    "Unrealized P&L ($)",
    "R-Multiple",
  ];

  const rows = positions.map((p) => {
    const m = calculatePositionMetrics(p, accountEquity);
    return [
      p.symbol,
      p.name,
      p.direction,
      p.entryDate,
      p.shares,
      p.entryPrice.toFixed(2),
      p.currentPrice.toFixed(2),
      p.initialStopLoss.toFixed(2),
      p.trailingStop.toFixed(2),
      m.openRiskDollars.toFixed(2),
      m.openRiskPct.toFixed(2),
      m.unrealizedPnl.toFixed(2),
      m.rMultiple.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  return [headers.join(","), ...rows].join("\n");
}

export function exportToJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}