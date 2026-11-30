import type { MarketTimeframe, OhlcvBar } from "./types";

/** Always discard supplied indicators: only complete raw-close windows are valid. */
export function calculateMovingAverages(bars: readonly OhlcvBar[]): OhlcvBar[] {
  const sums = { ma20: 0, ma50: 0, ma200: 0 };
  const windows = [["ma20", 20], ["ma50", 50], ["ma200", 200]] as const;
  return bars.map((bar, index) => {
    const { ma20: _20, ma50: _50, ma200: _200, ...raw } = bar;
    const result: OhlcvBar = { ...raw };
    for (const [key, period] of windows) {
      sums[key] += bar.close;
      const leaving = bars[index - period];
      if (leaving) sums[key] -= leaving.close;
      if (index + 1 >= period) result[key] = sums[key] / period;
    }
    return result;
  });
}

/** Calendar buckets, with only fully closed weekly/monthly periods included. */
export function aggregateClosedBars(
  daily: readonly OhlcvBar[],
  timeframe: Exclude<MarketTimeframe, "daily">,
  asOf: string,
): OhlcvBar[] {
  const cutoff = new Date(asOf).getTime();
  if (!Number.isFinite(cutoff)) return [];
  const buckets = new Map<string, { end: number; bar: OhlcvBar }>();
  for (const item of [...daily].sort((a, b) => a.time.localeCompare(b.time))) {
    const date = new Date(`${item.time}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.getTime() > cutoff) continue;
    let start: Date;
    let end: Date;
    if (timeframe === "monthly") {
      start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
      end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
    } else {
      start = new Date(date);
      start.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      end = new Date(start);
      // Weekly trading bar closes after Friday's session (Saturday 00:00 UTC).
      end.setUTCDate(start.getUTCDate() + 5);
    }
    if (end.getTime() > cutoff) continue;
    const key = start.toISOString().slice(0, 10);
    const existing = buckets.get(key);
    if (existing) {
      existing.bar.high = Math.max(existing.bar.high, item.high);
      existing.bar.low = Math.min(existing.bar.low, item.low);
      existing.bar.close = item.close;
      existing.bar.volume += item.volume;
    } else {
      buckets.set(key, { end: end.getTime(), bar: {
        time: key, open: item.open, high: item.high, low: item.low,
        close: item.close, volume: item.volume,
      } });
    }
  }
  return [...buckets.values()].map(({ bar }) => bar);
}