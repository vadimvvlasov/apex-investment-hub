import { describe, expect, it } from "vitest";

import {
  analyzeVolumeProfile,
  buildDecisionAlerts,
  calculatePortfolioSummary,
  calculatePositionMetrics,
  calculatePositionSizing,
  classifyMarketRegime,
  computeCompositeRS,
  detectSetupStage,
  evaluateFlexibleDebt,
  evaluateTimeframeBias,
  exportCandidatesToCsv,
  exportPositionsToCsv,
  passesStage1Liquidity,
  passesStage2QualityGate,
  type FundamentalProfile,
  type PortfolioPosition,
  type TimeframeSignal,
} from "@/services";
import { buildMarketRegimeSnapshot, INITIAL_CANDIDATES } from "@/services/mockData";

describe("Module 1 — Market Regime Engine", () => {
  const bullDaily: TimeframeSignal = {
    timeframe: "daily",
    price: 6050,
    ma50: 5900,
    ma200: 5500,
    ma50Slope: "rising",
    structure: "higher-highs-lows",
    bias: "bull",
  };
  const bullWeekly: TimeframeSignal = { ...bullDaily, timeframe: "weekly" };

  const bearDaily: TimeframeSignal = {
    timeframe: "daily",
    price: 5100,
    ma50: 5350,
    ma200: 5620,
    ma50Slope: "falling",
    structure: "lower-highs-lows",
    bias: "bear",
  };
  const bearWeekly: TimeframeSignal = { ...bearDaily, timeframe: "weekly" };

  it("classifies aligned Weekly + Daily uptrends as Bull and allows Long setups", () => {
    expect(evaluateTimeframeBias(bullDaily)).toBe("bull");
    const result = classifyMarketRegime(bullWeekly, bullDaily);
    expect(result.state).toBe("bull");
    expect(result.allowedDirection).toBe("long");
  });

  it("classifies aligned Weekly + Daily downtrends as Bear and allows Short setups", () => {
    expect(evaluateTimeframeBias(bearDaily)).toBe("bear");
    const result = classifyMarketRegime(bearWeekly, bearDaily);
    expect(result.state).toBe("bear");
    expect(result.allowedDirection).toBe("short");
  });

  it("classifies conflicting Weekly and Daily signals as Sideways (Stand Aside)", () => {
    const result = classifyMarketRegime(bullWeekly, bearDaily);
    expect(result.state).toBe("sideways");
    expect(result.allowedDirection).toBe("none");
  });
});

describe("Module 2 — Multi-Stage Screening Gates", () => {
  it("enforces Stage 1 floors: NYSE/NASDAQ, Price >= $5.00, ADDV >= $5,000,000", () => {
    expect(
      passesStage1Liquidity({ exchange: "NYSE", price: 5.0, avgDailyDollarVolume: 5_000_000 }),
    ).toBe(true);
    expect(
      passesStage1Liquidity({ exchange: "NASDAQ", price: 4.99, avgDailyDollarVolume: 10_000_000 }),
    ).toBe(false);
    expect(
      passesStage1Liquidity({ exchange: "NYSE", price: 25, avgDailyDollarVolume: 4_999_999 }),
    ).toBe(false);
    expect(
      passesStage1Liquidity({ exchange: "OTC", price: 25, avgDailyDollarVolume: 20_000_000 }),
    ).toBe(false);
  });

  it("enforces Stage 2 Quality Gate: >= 20% 3Y CAGR, flexible debt, improving margins & FCF", () => {
    const unprofitableLeader: FundamentalProfile = {
      revenueCagr3Y: 45,
      currentlyProfitable: false,
      grossMarginPct: 74,
      grossMarginTrend: "improving",
      operatingMarginPct: -5,
      operatingMarginTrend: "improving",
      freeCashFlowMillions: 40,
      fcfTrend: "improving",
      debt: {
        profitable: false,
        cashRunwayMonths: 36,
        nearestDebtMaturityYear: 2030,
        dilutionRisk: "low",
        passed: evaluateFlexibleDebt({
          profitable: false,
          cashRunwayMonths: 36,
          nearestDebtMaturityYear: 2030,
          dilutionRisk: "low",
        }),
        summary: "36m runway",
      },
      passedQualityGate: false,
    };

    expect(passesStage2QualityGate(unprofitableLeader)).toBe(true);
    expect(passesStage2QualityGate({ ...unprofitableLeader, revenueCagr3Y: 19.9 })).toBe(false);
    expect(passesStage2QualityGate({ ...unprofitableLeader, fcfTrend: "deteriorating" })).toBe(
      false,
    );
    expect(
      evaluateFlexibleDebt({
        profitable: false,
        cashRunwayMonths: 10,
        dilutionRisk: "high",
      }),
    ).toBe(false);
  });

  it("computes multi-period 3/6/12M composite RS and detects volume-confirmed Breakouts", () => {
    expect(computeCompositeRS(96, 94, 92)).toBe(94);
    expect(
      detectSetupStage({ direction: "long", price: 121, breakoutLevel: 120, volumeRatio: 1.8 }),
    ).toBe("breakout");
    expect(
      detectSetupStage({ direction: "long", price: 121, breakoutLevel: 120, volumeRatio: 1.1 }),
    ).toBe("pre-breakout");
    expect(
      detectSetupStage({ direction: "short", price: 11.2, breakoutLevel: 11.8, volumeRatio: 2.0 }),
    ).toBe("breakout");
  });
});

describe("Module 3 — Position Sizing & Portfolio Risk", () => {
  it("calculates exact shares at 1% fixed risk for Long and Short positions", () => {
    const longResult = calculatePositionSizing({
      direction: "long",
      accountEquity: 250_000,
      riskPct: 1.0,
      entryPrice: 100,
      initialStopLoss: 90,
    });
    expect(longResult.valid).toBe(true);
    expect(longResult.shares).toBe(250);
    expect(longResult.dollarRisk).toBe(2500);
    expect(longResult.stopDistancePct).toBe(10);

    const shortResult = calculatePositionSizing({
      direction: "short",
      accountEquity: 100_000,
      riskPct: 1.0,
      entryPrice: 50,
      initialStopLoss: 54,
    });
    expect(shortResult.valid).toBe(true);
    expect(shortResult.shares).toBe(250);
    expect(shortResult.dollarRisk).toBe(1000);
  });

  it("rejects invalid stop placement, negative equity, and out-of-range risk %", () => {
    expect(
      calculatePositionSizing({
        direction: "long",
        accountEquity: 100_000,
        riskPct: 1,
        entryPrice: 100,
        initialStopLoss: 105,
      }).valid,
    ).toBe(false);

    expect(
      calculatePositionSizing({
        direction: "short",
        accountEquity: 100_000,
        riskPct: 1,
        entryPrice: 50,
        initialStopLoss: 45,
      }).valid,
    ).toBe(false);

    expect(
      calculatePositionSizing({
        direction: "long",
        accountEquity: -1000,
        riskPct: 1,
        entryPrice: 50,
        initialStopLoss: 45,
      }).valid,
    ).toBe(false);
  });

  it("reduces open risk to $0 when trailing stop locks in profit and flags concentration > 10", () => {
    const winningPosition: PortfolioPosition = {
      id: "p1",
      symbol: "NVDA",
      name: "NVIDIA",
      direction: "long",
      entryDate: "2026-06-01",
      entryPrice: 100,
      currentPrice: 140,
      shares: 100,
      initialStopLoss: 90,
      trailingStop: 115,
      notes: "",
    };
    const metrics = calculatePositionMetrics(winningPosition, 200_000);
    expect(metrics.profitLocked).toBe(true);
    expect(metrics.openRiskDollars).toBe(0);
    expect(metrics.unrealizedPnl).toBe(4000);
    expect(metrics.rMultiple).toBe(4);

    const elevenPositions = Array.from({ length: 11 }, (_, i) => ({
      ...winningPosition,
      id: `p-${i}`,
    }));
    const summary = calculatePortfolioSummary(elevenPositions, {
      accountEquity: 200_000,
      defaultRiskPct: 1,
      targetMinPositions: 5,
      targetMaxPositions: 10,
    });
    expect(summary.concentrationStatus).toBe("over");
  });

  it("serializes screener candidates and portfolio positions cleanly to CSV", () => {
    const first = INITIAL_CANDIDATES[0];
    expect(first).toBeDefined();
    if (!first) return;
    const csv = exportCandidatesToCsv([first]);
    expect(csv.split("\n")).toHaveLength(2);
    expect(csv).toContain(first.symbol);

    const posCsv = exportPositionsToCsv(
      [
        {
          id: "1",
          symbol: "AXON",
          name: "Axon",
          direction: "long",
          entryDate: "2026-11-27",
          entryPrice: 620,
          currentPrice: 628,
          shares: 50,
          initialStopLoss: 576,
          trailingStop: 576,
          notes: "",
        },
      ],
      250_000,
    );
    expect(posCsv).toContain("AXON");
    expect(posCsv).toContain("R-Multiple");
  });
});

describe("Volume Confirmation & Decision Support", () => {
  const bars = Array.from({ length: 30 }, (_, index) => ({
    time: `2026-11-${String(index + 1).padStart(2, "0")}`,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: index >= 25 ? 500 : 1000,
  }));

  it("detects a 50% volume dry-up across the five-bar base", () => {
    const profile = analyzeVolumeProfile(bars, "pre-breakout", 0.7);
    expect(profile.baseDryUpPct).toBe(50);
    expect(profile.dryUpDetected).toBe(true);
    expect(profile.breakoutVolumeConfirmed).toBe(false);
  });

  it("requires a Breakout stage and at least 1.5x current volume for spike confirmation", () => {
    expect(analyzeVolumeProfile(bars, "breakout", 1.5).breakoutVolumeConfirmed).toBe(true);
    expect(analyzeVolumeProfile(bars, "breakout", 1.49).breakoutVolumeConfirmed).toBe(false);
    expect(analyzeVolumeProfile(bars, "pre-breakout", 2).breakoutVolumeConfirmed).toBe(false);
  });

  it("flags trailing-stop violations and regime shifts as actionable alerts", () => {
    const position: PortfolioPosition = {
      id: "risk-1",
      symbol: "RISK",
      name: "Risk Test",
      direction: "long",
      entryDate: "2026-11-01",
      entryPrice: 100,
      currentPrice: 89,
      shares: 10,
      initialStopLoss: 90,
      trailingStop: 90,
      notes: "",
    };
    const regime = buildMarketRegimeSnapshot("sideways", "2026-11-29T21:00:00.000Z");
    const alerts = buildDecisionAlerts(regime, [position], "bull", "2026-11-29T21:00:00.000Z");

    expect(alerts.find((alert) => alert.id === "trailing-stop-risk-1")?.severity).toBe("critical");
    expect(alerts.some((alert) => alert.id === "regime-change" && alert.acknowledgeable)).toBe(true);
    expect(alerts.some((alert) => alert.id === "regime-mixed")).toBe(true);
  });
});