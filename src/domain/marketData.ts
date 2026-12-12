import type { MarketDataMetadata, MarketHistory, MarketQuote, MarketTimeframe, OhlcvBar } from "./types";

export const MOCK_DATA_AS_OF = "2026-11-27T21:00:00.000Z";
/** Calendar-age budgets allow weekends/holidays; they do not certify trading freshness. */
export const STALE_AFTER_MS = {
  quote: 4 * 24 * 60 * 60 * 1000,
  daily: 4 * 24 * 60 * 60 * 1000,
  weekly: 10 * 24 * 60 * 60 * 1000,
  monthly: 40 * 24 * 60 * 60 * 1000,
} as const;

export type DataStatus = "mock" | "live" | "delayed" | "stale" | "missing" | "error";
export function getDataStatus(metadata?: MarketDataMetadata, now = Date.now()): DataStatus {
  if (!metadata || !metadata.source?.trim() || !metadata.asOf) return "missing";
  if (typeof metadata.isAdjusted !== "boolean" || typeof metadata.isStale !== "boolean") return "missing";
  const stamp = Date.parse(metadata.asOf);
  if (!Number.isFinite(stamp) || stamp > now) return "error";
  if (!Object.hasOwn(STALE_AFTER_MS, metadata.timeframe) || !["mock", "delayed", "live"].includes(metadata.mode)) return "error";
  if (metadata.isStale || now - stamp > STALE_AFTER_MS[metadata.timeframe]) return "stale";
  return metadata.mode;
}

/** Shared view-state decision: errors outrank loading, neither can imply live data. */
export function resolveDataStatus(metadata: MarketDataMetadata | undefined, now: number | null, loading = false, error?: string): DataStatus | "loading" {
  if (error) return "error";
  if (loading || now === null) return "loading";
  return getDataStatus(metadata, now);
}

export function canIssueFreshSignal(metadata?: MarketDataMetadata, now = Date.now()): boolean {
  const status = getDataStatus(metadata, now);
  return status === "live" || status === "delayed";
}

export function mockMetadata(timeframe: MarketDataMetadata["timeframe"] = "quote", asOf = MOCK_DATA_AS_OF): MarketDataMetadata {
  const metadata: MarketDataMetadata = {
    source: "Synthetic demo dataset", mode: "mock", asOf, isAdjusted: false, isStale: false, timeframe,
  };
  return { ...metadata, isStale: getDataStatus(metadata) === "stale" };
}

export function historyMetadata(metadata: MarketDataMetadata | undefined, timeframe: MarketTimeframe, bars: readonly OhlcvBar[], now = Date.now()): MarketDataMetadata | undefined {
  const last = bars.at(-1);
  if (!metadata || !last) return undefined;
  if (!Number.isFinite(Date.parse(metadata.asOf)) || !Number.isFinite(Date.parse(last.time))) {
    return { ...metadata, timeframe, isStale: true };
  }
  let asOf = metadata.asOf;
  if (timeframe !== "daily") {
    const periodEnd = new Date(`${last.time}T00:00:00Z`);
    if (timeframe === "monthly") {
      periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
      asOf = new Date(Math.min(periodEnd.getTime() - 1, Date.parse(metadata.asOf))).toISOString();
    } else {
      periodEnd.setUTCDate(periodEnd.getUTCDate() + 4);
      periodEnd.setUTCHours(21, 0, 0, 0);
      asOf = new Date(Math.min(periodEnd.getTime(), Date.parse(metadata.asOf))).toISOString();
    }
  }
  // A quote's calendar-age flag is not the weekly/monthly history's age flag.
  const next: MarketDataMetadata = { ...metadata, timeframe, asOf, isStale: metadata.timeframe === timeframe ? metadata.isStale : false };
  return { ...next, isStale: getDataStatus(next, now) === "stale" };
}

function requireValidMetadata(metadata: MarketDataMetadata): void {
  const status = getDataStatus(metadata);
  if (status === "missing" || status === "error") throw new Error("Market data provenance is missing or invalid.");
}
export function validateQuote(quote: MarketQuote): MarketQuote {
  requireValidMetadata(quote.metadata);
  if (!quote.symbol || !Number.isFinite(quote.price) || quote.price <= 0 || quote.metadata.timeframe !== "quote") throw new Error("Invalid market quote.");
  return { ...quote, metadata: { ...quote.metadata, isStale: getDataStatus(quote.metadata) === "stale" } };
}
export function validateHistory(history: MarketHistory): MarketHistory {
  requireValidMetadata(history.metadata);
  if (!history.symbol || history.metadata.timeframe === "quote" || !Array.isArray(history.bars) || history.bars.length === 0) throw new Error("Market history is unavailable.");
  let previous = "";
  for (const bar of history.bars) {
    if (bar.time <= previous || !/^\d{4}-\d{2}-\d{2}$/.test(bar.time) || !Number.isFinite(Date.parse(bar.time)) ||
      Date.parse(bar.time) > Date.parse(history.metadata.asOf) ||
      ![bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite) ||
      bar.low <= 0 || bar.volume < 0 || bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) throw new Error("Invalid OHLCV history.");
    previous = bar.time;
  }
  return { ...history, metadata: { ...history.metadata, isStale: getDataStatus(history.metadata) === "stale" } };
}