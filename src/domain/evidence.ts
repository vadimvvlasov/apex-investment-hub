import type { MarketTimeframe, SignalKey, StockCandidate } from "./types";

export function buildTimeframeEvidence(candidate: StockCandidate) {
  return (["monthly", "weekly", "daily"] as const).map((timeframe: MarketTimeframe) => {
    const bars = timeframe === "monthly" ? candidate.monthlyBars ?? [] : timeframe === "weekly" ? candidate.weeklyBars : candidate.dailyBars;
    const last = bars.at(-1);
    const title = timeframe[0]?.toUpperCase() + timeframe.slice(1);
    return {
      timeframe, title,
      signal: `${timeframe}-evidence` as SignalKey,
      checked: "Closed OHLCV history; last bar and complete-window SMA measurements. Phase criteria are undecided.",
      measurements: last
        ? `${bars.length} bars · Last ${last.time} · O ${last.open.toFixed(2)} H ${last.high.toFixed(2)} L ${last.low.toFixed(2)} C ${last.close.toFixed(2)} · Volume ${last.volume} · SMA50 ${last.ma50?.toFixed(2) ?? "unavailable"} · SMA200 ${last.ma200?.toFixed(2) ?? "unavailable"}`
        : "No bars available",
    };
  });
}
