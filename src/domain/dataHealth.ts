import { getDataStatus } from "./marketData";
import type { DataHealthRow, MarketDataMetadata, OhlcvBar } from "./types";

function weekdaysBetween(fromExclusive: string, toExclusive: string): number {
  const start = Date.parse(`${fromExclusive}T00:00:00Z`);
  const end = Date.parse(`${toExclusive}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  let count = 0;
  for (let t = start + 86_400_000; t < end; t += 86_400_000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
  }
  return count;
}

/** Calendar-weekday counts only (no exchange holiday calendar): measured values, not verdicts. */
export function summarizeDataHealth(symbol: string, bars: readonly OhlcvBar[], metadata: MarketDataMetadata | undefined, now = Date.now()): DataHealthRow {
  const last = bars.at(-1)?.time ?? null;
  let missingBars = 0;
  for (let i = 1; i < bars.length; i += 1) {
    const prev = bars[i - 1];
    const cur = bars[i];
    if (prev && cur) missingBars += weekdaysBetween(prev.time, cur.time);
  }
  const asOfDay = new Date(now).toISOString().slice(0, 10);
  const staleBars = last && asOfDay ? weekdaysBetween(last, asOfDay) + (asOfDay > last && ![0, 6].includes(new Date(`${asOfDay}T00:00:00Z`).getUTCDay()) ? 1 : 0) : 0;
  return {
    symbol,
    source: metadata?.source ?? "Unknown source",
    mode: metadata?.mode ?? "unavailable",
    asOf: metadata?.asOf ?? null,
    lastBarDate: last,
    missingBars,
    staleBars,
    simulated: metadata?.mode === "mock",
    ...(["stale", "missing", "error"].includes(getDataStatus(metadata, now)) ? { error: `Data is ${getDataStatus(metadata, now)}; no fresh prices available.` } : {}),
  };
}

export function unavailableHealth(symbol: string, reason: string, metadata?: MarketDataMetadata): DataHealthRow {
  return { symbol, source: metadata?.source ?? "Unknown source", mode: "unavailable", asOf: metadata?.asOf ?? null,
    lastBarDate: null, missingBars: 0, staleBars: 0, simulated: metadata?.mode === "mock", error: reason };
}
