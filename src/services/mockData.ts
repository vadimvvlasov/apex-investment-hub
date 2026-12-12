import { aggregateClosedBars, calculateMovingAverages, stripIndicators } from "./indicators";
import { MOCK_DATA_AS_OF, mockMetadata } from "./marketData";
import {
  analyzeVolumeProfile,
  classifyMarketRegime,
  computeCompositeRS,
  detectSetupStage,
  evaluateFlexibleDebt,
  evaluateTimeframeBias,
  passesStage2QualityGate,
} from "./domain";
import type {
  AccountSettings,
  DebtProfile,
  Exchange,
  FundamentalProfile,
  MarketCapTier,
  MarketRegimeSnapshot,
  MarketRegimeState,
  OhlcvBar,
  PortfolioPosition,
  StockCandidate,
  TimeframeSignal,
  TradeDirection,
  TrajectoryDirection,
} from "./types";

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function generateOhlcvSeries(opts: {
  seed: number;
  count: number;
  stepDays: number;
  startPrice: number;
  endPrice: number;
  consolidationBars: number;
  breakoutSpike: boolean;
  baseVolume: number;
  direction: TradeDirection | "sideways";
}): OhlcvBar[] {
  const rand = seededRandom(opts.seed);
  const bars: OhlcvBar[] = [];
  const endDate = new Date("2026-11-27T00:00:00Z");
  const dates: string[] = [];

  const cursor = new Date(endDate);
  while (dates.length < opts.count) {
    const day = cursor.getUTCDay();
    if (opts.stepDays >= 5 || (day !== 0 && day !== 6)) {
      dates.unshift(formatIsoDate(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() - (opts.stepDays >= 5 ? 7 : 1));
  }

  const trendEndIndex = Math.max(10, opts.count - opts.consolidationBars - (opts.breakoutSpike ? 2 : 0));
  const pivotPrice =
    opts.direction === "sideways"
      ? opts.endPrice
      : opts.breakoutSpike
        ? opts.endPrice * (opts.direction === "long" ? 0.962 : 1.038)
        : opts.endPrice * (opts.direction === "long" ? 1.012 : 0.988);

  let prevClose = opts.startPrice;
  for (let i = 0; i < opts.count; i += 1) {
    const dateStr = dates[i] ?? "2026-11-27";
    let target: number;
    let volScale = 0.018;
    let volume = Math.round(opts.baseVolume * (0.75 + rand() * 0.5));

    if (opts.direction === "sideways") {
      const wave = Math.sin(i / 7) * opts.startPrice * 0.032;
      target = opts.startPrice + wave;
      volScale = 0.015;
    } else if (i < trendEndIndex) {
      const progress = i / trendEndIndex;
      const wave = Math.sin(i / 6) * Math.abs(pivotPrice - opts.startPrice) * 0.06;
      target = opts.startPrice + (pivotPrice - opts.startPrice) * progress + wave;
    } else if (opts.breakoutSpike && i >= opts.count - 2) {
      const step = i === opts.count - 1 ? 1 : 0.55;
      target = pivotPrice + (opts.endPrice - pivotPrice) * step;
      volume = Math.round(opts.baseVolume * (i === opts.count - 1 ? 2.15 : 1.65));
      volScale = 0.012;
    } else {
      // Tight consolidation near resistance/support with contracting volume
      const tightOffset = Math.sin((i - trendEndIndex) * 0.85) * pivotPrice * 0.018;
      target = pivotPrice * (opts.direction === "long" ? 0.985 : 1.015) + tightOffset;
      volume = Math.round(opts.baseVolume * (0.58 + rand() * 0.35));
      volScale = 0.01;
    }

    const open = Number((prevClose * (1 + (rand() - 0.5) * 0.008)).toFixed(2));
    const close = Number(
      (i === opts.count - 1 ? opts.endPrice : target * (1 + (rand() - 0.5) * volScale)).toFixed(2),
    );
    const wick = Math.max(Math.abs(close - open) * 0.6, close * 0.007);
    const high = Number((Math.max(open, close) + wick * (0.4 + rand() * 0.8)).toFixed(2));
    const low = Number(Math.max(1, Math.min(open, close) - wick * (0.4 + rand() * 0.8)).toFixed(2));

    bars.push({ time: dateStr, open, high, low, close, volume });
    prevClose = close;
  }

  return stripIndicators(bars);
}

export function buildMarketRegimeSnapshot(
  state: MarketRegimeState,
  lastScanAt: string,
): MarketRegimeSnapshot {
  const endPrice = state === "bull" ? 6048.25 : state === "bear" ? 5112.6 : 5742.1;
  const startPrice = state === "bull" ? 4320 : state === "bear" ? 6980 : 5755;
  const direction = state === "bull" ? "long" : state === "bear" ? "short" : "sideways";
  const rawDaily = generateOhlcvSeries({
    seed: state === "bull" ? 101 : state === "bear" ? 202 : 303,
    count: 1300, stepDays: 1, startPrice, endPrice,
    consolidationBars: 0, breakoutSpike: false,
    baseVolume: 3_600_000_000, direction,
  });
  const dailyBars = calculateMovingAverages(rawDaily);
  const weeklyBars = calculateMovingAverages(aggregateClosedBars(rawDaily, "weekly", MOCK_DATA_AS_OF));
  const monthlyBars = stripIndicators(aggregateClosedBars(rawDaily, "monthly", MOCK_DATA_AS_OF));
  const signal = (bars: OhlcvBar[], timeframe: "daily" | "weekly"): TimeframeSignal => {
    const last = bars.at(-1);
    const previous = bars.at(-6);
    if (!last || last.ma50 === undefined || last.ma200 === undefined) {
      throw new Error("Demo history must include full SMA50/200 windows.");
    }
    const change = last.ma50 - (previous?.ma50 ?? last.ma50);
    const values: Omit<TimeframeSignal, "bias"> = {
      timeframe, price: last.close, ma50: last.ma50, ma200: last.ma200,
      ma50Slope: change === 0 ? "flat" : change > 0 ? "rising" : "falling",
      structure: state === "bull" ? "higher-highs-lows" : state === "bear" ? "lower-highs-lows" : "mixed",
    };
    return { ...values, bias: evaluateTimeframeBias(values) };
  };
  const daily = signal(dailyBars, "daily");
  const weekly = signal(weeklyBars, "weekly");
  // Market mode is an explicitly selected demo scenario, not a real-market conclusion.
  const selected = classifyMarketRegime({ ...weekly, bias: state }, { ...daily, bias: state });
  return {
    symbol: "SPX", ...selected, state,
    headline: state === "bear" ? selected.headline : `${state === "sideways" ? "Sideways / Mixed" : "Bull"} simulation scenario — rule pending decision (D-012)`,
    lastUpdated: MOCK_DATA_AS_OF, lastScanAt, isSimulatedScenario: true,
    dataMetadata: mockMetadata(), daily, weekly, dailyBars, weeklyBars, monthlyBars,
  };
}

interface CandidateSeed {
  seed: number;
  symbol: string;
  name: string;
  sector: string;
  exchange: Exchange;
  marketCapTier: MarketCapTier;
  marketCapBillions: number;
  price: number;
  changePct: number;
  avgDailyDollarVolume: number;
  revenueCagr3Y: number;
  currentlyProfitable: boolean;
  grossMarginPct: number;
  grossMarginTrend: TrajectoryDirection;
  operatingMarginPct: number;
  operatingMarginTrend: TrajectoryDirection;
  freeCashFlowMillions: number;
  fcfTrend: TrajectoryDirection;
  debt: Omit<DebtProfile, "passed">;
  rs3m: number;
  rs6m: number;
  rs12m: number;
  direction: TradeDirection;
  consolidationDays: number;
  breakoutLevel: number;
  suggestedStopLoss: number;
  volumeRatio: number;
  startDailyPrice: number;
  startWeeklyPrice: number;
  tags: string[];
  notes: string;
  reviewStatus?: "pending" | "watchlist" | "dismissed";
}

function buildCandidate(s: CandidateSeed): StockCandidate {
  const debtPassed = evaluateFlexibleDebt(s.debt);
  const debt: DebtProfile = { ...s.debt, passed: debtPassed };
  const fundamentalsDraft: FundamentalProfile = {
    revenueCagr3Y: s.revenueCagr3Y,
    currentlyProfitable: s.currentlyProfitable,
    grossMarginPct: s.grossMarginPct,
    grossMarginTrend: s.grossMarginTrend,
    operatingMarginPct: s.operatingMarginPct,
    operatingMarginTrend: s.operatingMarginTrend,
    freeCashFlowMillions: s.freeCashFlowMillions,
    fcfTrend: s.fcfTrend,
    debt,
    passedQualityGate: false,
  };
  fundamentalsDraft.passedQualityGate = passesStage2QualityGate(fundamentalsDraft);

  const composite = computeCompositeRS(s.rs3m, s.rs6m, s.rs12m);
  const stage = detectSetupStage({
    direction: s.direction,
    price: s.price,
    breakoutLevel: s.breakoutLevel,
    volumeRatio: s.volumeRatio,
  });
  const distanceToBreakoutPct = Number(
    (((s.price - s.breakoutLevel) / s.breakoutLevel) * 100).toFixed(2),
  );
  const baseSharesVol = Math.max(150_000, Math.round(s.avgDailyDollarVolume / s.price));
  const rawDaily = generateOhlcvSeries({
    seed: s.seed,
    count: 1300,
    stepDays: 1,
    startPrice: s.startWeeklyPrice,
    endPrice: s.price,
    consolidationBars: Math.min(28, Math.max(10, Math.round(s.consolidationDays / 2))),
    breakoutSpike: stage === "breakout",
    baseVolume: baseSharesVol,
    direction: s.direction,
  });
  const dailyBars = calculateMovingAverages(rawDaily);
  const weeklyBars = calculateMovingAverages(aggregateClosedBars(rawDaily, "weekly", MOCK_DATA_AS_OF));
  const monthlyBars = stripIndicators(aggregateClosedBars(rawDaily, "monthly", MOCK_DATA_AS_OF));

  return {
    symbol: s.symbol,
    name: s.name,
    sector: s.sector,
    exchange: s.exchange,
    marketCapTier: s.marketCapTier,
    marketCapBillions: s.marketCapBillions,
    price: s.price,
    changePct: s.changePct,
    avgDailyDollarVolume: s.avgDailyDollarVolume,
    fundamentals: fundamentalsDraft,
    relativeStrength: { rs3m: s.rs3m, rs6m: s.rs6m, rs12m: s.rs12m, composite },
    technical: {
      freshSignalEligible: false,
      direction: s.direction,
      stage,
      weeklyTrendAligned: true,
      dailyTrendAligned: true,
      consolidationDays: s.consolidationDays,
      breakoutLevel: s.breakoutLevel,
      suggestedStopLoss: s.suggestedStopLoss,
      volumeRatio: s.volumeRatio,
      distanceToBreakoutPct,
      volumeProfile: analyzeVolumeProfile(dailyBars, stage, s.volumeRatio),
    },
    reviewStatus: s.reviewStatus ?? "pending",
    checklist: {
      weeklyTrendClean: s.reviewStatus === "watchlist",
      rsLeadershipConfirmed: s.reviewStatus === "watchlist",
      tightConsolidationBase: s.reviewStatus === "watchlist",
      volumeConfirmation: stage === "breakout" && s.reviewStatus === "watchlist",
      cleanOverheadStructure: s.reviewStatus === "watchlist",
    },
    tags: s.tags,
    notes: s.notes,
    dailyBars,
    weeklyBars,
    monthlyBars,
    dataMetadata: mockMetadata(),
  };
}

export const INITIAL_CANDIDATES: StockCandidate[] = [
  buildCandidate({
    seed: 1001,
    symbol: "AXON",
    name: "Axon Enterprise Inc.",
    sector: "Aerospace & Public Safety",
    exchange: "NASDAQ",
    marketCapTier: "Large",
    marketCapBillions: 48.2,
    price: 628.4,
    changePct: 4.18,
    avgDailyDollarVolume: 412_000_000,
    revenueCagr3Y: 33.6,
    currentlyProfitable: true,
    grossMarginPct: 61.4,
    grossMarginTrend: "improving",
    operatingMarginPct: 16.8,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 382,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 0.4,
      interestCoverage: 19.2,
      dilutionRisk: "low",
      summary: "Net cash balance sheet with 19.2x interest coverage",
    },
    rs3m: 96,
    rs6m: 97,
    rs12m: 98,
    direction: "long",
    consolidationDays: 34,
    breakoutLevel: 612.0,
    suggestedStopLoss: 576.0,
    volumeRatio: 2.18,
    startDailyPrice: 468,
    startWeeklyPrice: 245,
    tags: ["All-Time High", "Cloud Recurring"],
    notes: "Clean 7-week flat base above rising 50DMA; cleared $612 pivot on 2.18x volume.",
    reviewStatus: "watchlist",
  }),
  buildCandidate({
    seed: 1002,
    symbol: "ALAB",
    name: "Astera Labs Inc.",
    sector: "Semiconductors",
    exchange: "NASDAQ",
    marketCapTier: "Mid",
    marketCapBillions: 19.4,
    price: 121.6,
    changePct: 5.42,
    avgDailyDollarVolume: 286_000_000,
    revenueCagr3Y: 88.2,
    currentlyProfitable: false,
    grossMarginPct: 76.1,
    grossMarginTrend: "improving",
    operatingMarginPct: -4.2,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 94,
    fcfTrend: "improving",
    debt: {
      profitable: false,
      cashRunwayMonths: 64,
      nearestDebtMaturityYear: 2030,
      dilutionRisk: "low",
      summary: "64m cash runway, zero near-term maturities, positive FCF inflection",
    },
    rs3m: 98,
    rs6m: 95,
    rs12m: 92,
    direction: "long",
    consolidationDays: 26,
    breakoutLevel: 117.5,
    suggestedStopLoss: 108.4,
    volumeRatio: 2.34,
    startDailyPrice: 74,
    startWeeklyPrice: 44,
    tags: ["AI Interconnect", "FCF Inflection"],
    notes: "High-growth non-GAAP leader breaking out of tight handle; rapid operating leverage.",
  }),
  buildCandidate({
    seed: 1003,
    symbol: "VRT",
    name: "Vertiv Holdings Co.",
    sector: "Industrial Infrastructure",
    exchange: "NYSE",
    marketCapTier: "Large",
    marketCapBillions: 49.8,
    price: 132.4,
    changePct: 3.12,
    avgDailyDollarVolume: 645_000_000,
    revenueCagr3Y: 22.8,
    currentlyProfitable: true,
    grossMarginPct: 37.9,
    grossMarginTrend: "improving",
    operatingMarginPct: 18.4,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 1120,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 1.5,
      interestCoverage: 9.8,
      dilutionRisk: "low",
      summary: "Deleveraged to 1.5x Net Debt/EBITDA with strong FCF conversion",
    },
    rs3m: 93,
    rs6m: 94,
    rs12m: 96,
    direction: "long",
    consolidationDays: 42,
    breakoutLevel: 129.8,
    suggestedStopLoss: 120.5,
    volumeRatio: 1.84,
    startDailyPrice: 92,
    startWeeklyPrice: 48,
    tags: ["Power & Cooling", "Institutional Leader"],
    notes: "Multi-quarter relative strength leader clearing 8-week base with volume expansion.",
  }),
  buildCandidate({
    seed: 1004,
    symbol: "DUOL",
    name: "Duolingo Inc.",
    sector: "Consumer Software",
    exchange: "NASDAQ",
    marketCapTier: "Mid",
    marketCapBillions: 16.7,
    price: 368.5,
    changePct: 0.74,
    avgDailyDollarVolume: 194_000_000,
    revenueCagr3Y: 42.1,
    currentlyProfitable: true,
    grossMarginPct: 73.2,
    grossMarginTrend: "stable",
    operatingMarginPct: 11.4,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 268,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 0.0,
      interestCoverage: 42.0,
      dilutionRisk: "low",
      summary: "Zero debt, $890M cash reserve, expanding FCF margin",
    },
    rs3m: 94,
    rs6m: 91,
    rs12m: 93,
    direction: "long",
    consolidationDays: 29,
    breakoutLevel: 374.0,
    suggestedStopLoss: 348.0,
    volumeRatio: 0.86,
    startDailyPrice: 274,
    startWeeklyPrice: 165,
    tags: ["Tight Base", "Zero Debt"],
    notes: "Contracting daily ranges right below $374 resistance; volume drying up cleanly.",
    reviewStatus: "watchlist",
  }),
  buildCandidate({
    seed: 1005,
    symbol: "HIMS",
    name: "Hims & Hers Health Inc.",
    sector: "Digital Healthcare",
    exchange: "NYSE",
    marketCapTier: "Small",
    marketCapBillions: 6.4,
    price: 29.45,
    changePct: 1.12,
    avgDailyDollarVolume: 148_000_000,
    revenueCagr3Y: 64.8,
    currentlyProfitable: true,
    grossMarginPct: 81.2,
    grossMarginTrend: "improving",
    operatingMarginPct: 7.9,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 174,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 0.0,
      interestCoverage: 35.0,
      dilutionRisk: "low",
      summary: "Debt-free balance sheet with accelerating free cash flow",
    },
    rs3m: 91,
    rs6m: 94,
    rs12m: 95,
    direction: "long",
    consolidationDays: 22,
    breakoutLevel: 30.2,
    suggestedStopLoss: 27.1,
    volumeRatio: 0.92,
    startDailyPrice: 19.5,
    startWeeklyPrice: 9.2,
    tags: ["Small Cap Leader", "80%+ GM"],
    notes: "Constructive shelf under $30.20 psychological pivot; volume rule pending decision (D-003).",
  }),
  buildCandidate({
    seed: 1006,
    symbol: "SAMS",
    name: "Samsara Inc.",
    sector: "Industrial IoT",
    exchange: "NYSE",
    marketCapTier: "Mid",
    marketCapBillions: 28.9,
    price: 51.8,
    changePct: 0.62,
    avgDailyDollarVolume: 162_000_000,
    revenueCagr3Y: 38.4,
    currentlyProfitable: false,
    grossMarginPct: 76.8,
    grossMarginTrend: "improving",
    operatingMarginPct: -6.1,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 118,
    fcfTrend: "improving",
    debt: {
      profitable: false,
      cashRunwayMonths: 52,
      nearestDebtMaturityYear: 2029,
      dilutionRisk: "moderate",
      summary: "52m cash runway and positive FCF; manageable SBC dilution",
    },
    rs3m: 89,
    rs6m: 90,
    rs12m: 91,
    direction: "long",
    consolidationDays: 38,
    breakoutLevel: 53.1,
    suggestedStopLoss: 48.6,
    volumeRatio: 0.78,
    startDailyPrice: 38.4,
    startWeeklyPrice: 24.0,
    tags: ["Unprofitable Quality Growth", "Weekly Uptrend"],
    notes: "GAAP losses narrowing rapidly every quarter while FCF expands; coiling under $53.10.",
  }),
  buildCandidate({
    seed: 1007,
    symbol: "MOD",
    name: "Modine Manufacturing Co.",
    sector: "Thermal Management",
    exchange: "NYSE",
    marketCapTier: "Small",
    marketCapBillions: 7.3,
    price: 138.9,
    changePct: 3.65,
    avgDailyDollarVolume: 88_000_000,
    revenueCagr3Y: 21.5,
    currentlyProfitable: true,
    grossMarginPct: 24.4,
    grossMarginTrend: "improving",
    operatingMarginPct: 12.1,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 164,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 1.1,
      interestCoverage: 11.4,
      dilutionRisk: "low",
      summary: "Low 1.1x leverage, strong interest coverage",
    },
    rs3m: 92,
    rs6m: 93,
    rs12m: 96,
    direction: "long",
    consolidationDays: 31,
    breakoutLevel: 135.5,
    suggestedStopLoss: 125.0,
    volumeRatio: 1.91,
    startDailyPrice: 102,
    startWeeklyPrice: 54,
    tags: ["Data Center Cooling", "Breakout Confirmed"],
    notes: "Decisive close above 6-week resistance with strong institutional accumulation.",
  }),
  buildCandidate({
    seed: 1008,
    symbol: "CAVA",
    name: "CAVA Group Inc.",
    sector: "Consumer Dining",
    exchange: "NYSE",
    marketCapTier: "Mid",
    marketCapBillions: 15.8,
    price: 137.2,
    changePct: -0.35,
    avgDailyDollarVolume: 224_000_000,
    revenueCagr3Y: 31.2,
    currentlyProfitable: true,
    grossMarginPct: 25.1,
    grossMarginTrend: "improving",
    operatingMarginPct: 6.4,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 72,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 0.2,
      interestCoverage: 28.0,
      dilutionRisk: "low",
      summary: "Net cash position funding unit expansion organically",
    },
    rs3m: 90,
    rs6m: 92,
    rs12m: 95,
    direction: "long",
    consolidationDays: 19,
    breakoutLevel: 141.0,
    suggestedStopLoss: 129.5,
    volumeRatio: 0.81,
    startDailyPrice: 98,
    startWeeklyPrice: 52,
    tags: ["Unit Growth", "Pre-Breakout"],
    notes: "Holding rising 20/50DMA tightly; waiting for clean close above $141.",
  }),
  buildCandidate({
    seed: 1009,
    symbol: "WOLF",
    name: "Wolfspeed Inc.",
    sector: "Power Semiconductors",
    exchange: "NYSE",
    marketCapTier: "Small",
    marketCapBillions: 1.4,
    price: 11.2,
    changePct: -4.85,
    avgDailyDollarVolume: 76_000_000,
    revenueCagr3Y: 20.8,
    currentlyProfitable: false,
    grossMarginPct: 12.4,
    grossMarginTrend: "improving",
    operatingMarginPct: -29.0,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: -420,
    fcfTrend: "improving",
    debt: {
      profitable: false,
      cashRunwayMonths: 22,
      nearestDebtMaturityYear: 2028,
      dilutionRisk: "moderate",
      summary: "22m liquidity runway; heavy capex cycle under pressure",
    },
    rs3m: 9,
    rs6m: 7,
    rs12m: 5,
    direction: "short",
    consolidationDays: 24,
    breakoutLevel: 11.8,
    suggestedStopLoss: 13.1,
    volumeRatio: 2.04,
    startDailyPrice: 22.5,
    startWeeklyPrice: 44.0,
    tags: ["Bear Breakdown", "RS Laggard"],
    notes: "Weekly and Daily downtrend aligned; breaking below bear flag support on 2.04x volume.",
  }),
  buildCandidate({
    seed: 1010,
    symbol: "ENPH",
    name: "Enphase Energy Inc.",
    sector: "Solar Equipment",
    exchange: "NASDAQ",
    marketCapTier: "Mid",
    marketCapBillions: 9.1,
    price: 67.4,
    changePct: -1.15,
    avgDailyDollarVolume: 185_000_000,
    revenueCagr3Y: 21.4,
    currentlyProfitable: true,
    grossMarginPct: 46.2,
    grossMarginTrend: "stable",
    operatingMarginPct: 13.5,
    operatingMarginTrend: "improving",
    freeCashFlowMillions: 410,
    fcfTrend: "improving",
    debt: {
      profitable: true,
      netDebtToEbitda: 0.6,
      interestCoverage: 14.0,
      dilutionRisk: "low",
      summary: "Manageable convertible debt; weak technical price structure",
    },
    rs3m: 14,
    rs6m: 12,
    rs12m: 11,
    direction: "short",
    consolidationDays: 21,
    breakoutLevel: 65.5,
    suggestedStopLoss: 72.8,
    volumeRatio: 0.91,
    startDailyPrice: 106,
    startWeeklyPrice: 142,
    tags: ["Bear Flag", "Pre-Breakdown"],
    notes: "Tight bear consolidation under falling 50DMA; watch for breakdown below $65.50 in Bear regime.",
  }),
];

export const INITIAL_ACCOUNT_SETTINGS: AccountSettings = {
  accountEquity: 250_000,
  defaultRiskPct: 0,
  targetMinPositions: 0,
  targetMaxPositions: 0,
};

export const INITIAL_POSITIONS: PortfolioPosition[] = [
  {
    id: "pos-nvda",
    symbol: "NVDA",
    name: "NVIDIA Corp.",
    direction: "long",
    entryDate: "2026-06-14",
    entryPrice: 118.4,
    currentPrice: 144.8,
    shares: 265,
    initialStopLoss: 109.0,
    trailingStop: 128.5,
    notes: "Primary secular AI trend leader; trailing stop raised above entry locking in +1.07R.",
  },
  {
    id: "pos-pltr",
    symbol: "PLTR",
    name: "Palantir Technologies Inc.",
    direction: "long",
    entryDate: "2026-08-08",
    entryPrice: 36.2,
    currentPrice: 61.5,
    shares: 780,
    initialStopLoss: 33.0,
    trailingStop: 51.0,
    notes: "Breakout from multi-year base; compounding with trailing weekly swing low.",
  },
  {
    id: "pos-ge",
    symbol: "GE",
    name: "GE Aerospace",
    direction: "long",
    entryDate: "2026-10-21",
    entryPrice: 174.5,
    currentPrice: 184.2,
    shares: 220,
    initialStopLoss: 163.2,
    trailingStop: 168.0,
    notes: "Aerospace aftermarket compounder; initial stop trailed partway as trend builds.",
  },
  {
    id: "pos-fslr",
    symbol: "APP",
    name: "AppLovin Corp.",
    direction: "long",
    entryDate: "2026-11-12",
    entryPrice: 292.0,
    currentPrice: 308.4,
    shares: 112,
    initialStopLoss: 270.0,
    trailingStop: 270.0,
    notes: "Fresh breakout entry sized at 0.99% equity risk; initial hard stop active.",
  },
];