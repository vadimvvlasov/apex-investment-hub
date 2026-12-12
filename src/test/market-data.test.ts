import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aggregateClosedBars, calculateMovingAverages, canIssueFreshSignal, getDataStatus,
  historyMetadata, HttpApexLedgerService, MockApexLedgerService, resolveDataStatus, STALE_AFTER_MS,
  type MarketDataMetadata, type OhlcvBar,
} from "@/services";

const now = Date.parse("2026-11-30T03:00:00Z");
const metadata: MarketDataMetadata = {
  source: "Test provider", mode: "live", asOf: "2026-11-27T21:00:00Z",
  isAdjusted: true, isStale: false, timeframe: "quote",
};
const bar = (time: string, close: number, volume = 10): OhlcvBar => ({
  time, open: close, high: close + 1, low: Math.max(0.5, close - 1), close, volume,
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Complete-window SMA", () => {
  const bars = Array.from({ length: 201 }, (_, i) => bar(new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10), i + 1));
  it("SMA20 uses exactly 20 closes", () => {
    const result = calculateMovingAverages(bars);
    expect(result[18]?.ma20).toBeUndefined();
    expect(result[19]?.ma20).toBe(10.5);
    expect(result[20]?.ma20).toBe(11.5);
  });
  it("SMA50 uses exactly 50 closes", () => {
    const result = calculateMovingAverages(bars);
    expect(result[48]?.ma50).toBeUndefined();
    expect(result[49]?.ma50).toBe(25.5);
    expect(result[50]?.ma50).toBe(26.5);
  });
  it("SMA200 is absent at 199 bars and starts exactly at bar 200", () => {
    expect(calculateMovingAverages(bars.slice(0, 199)).at(-1)?.ma200).toBeUndefined();
    expect(calculateMovingAverages(bars.slice(0, 200)).at(-1)?.ma200).toBe(100.5);
    expect(calculateMovingAverages(bars).at(-1)?.ma200).toBe(101.5);
  });
  it("discards supplied partial-window indicator values", () => {
    expect(calculateMovingAverages([{ ...bar("2026-01-01", 100), ma20: 1, ma50: 1, ma200: 1 }])[0])
      .toEqual(bar("2026-01-01", 100));
  });
});

describe("Closed calendar OHLCV", () => {
  it("aggregates OHLCV and excludes the current incomplete month", () => {
    const daily = [bar("2026-01-01", 10, 100), { ...bar("2026-01-30", 20, 200), high: 25, low: 8 }, bar("2026-02-02", 30, 300)];
    expect(aggregateClosedBars(daily, "monthly", "2026-02-15T21:00:00Z"))
      .toEqual([{ time: "2026-01-01", open: 10, high: 25, low: 8, close: 20, volume: 300 }]);
  });
  it("closes leap-year February only after the month ends", () => {
    const daily = [bar("2024-02-01", 10), bar("2024-02-29", 20)];
    expect(aggregateClosedBars(daily, "monthly", "2024-02-29T23:59:59Z")).toHaveLength(0);
    expect(aggregateClosedBars(daily, "monthly", "2024-03-01T00:00:00Z")[0]?.close).toBe(20);
  });
  it("includes a weekly bar only at Friday's market close", () => {
    const daily = [bar("2026-11-23", 10), bar("2026-11-27", 20)];
    expect(aggregateClosedBars(daily, "weekly", "2026-11-27T20:59:59Z")).toHaveLength(0);
    expect(aggregateClosedBars(daily, "weekly", "2026-11-27T21:00:00Z"))
      .toEqual([{ time: "2026-11-23", open: 10, high: 21, low: 9, close: 20, volume: 20 }]);
  });
});

describe("Provenance and freshness decisions", () => {
  it("never certifies synthetic data as a fresh real-market signal", () => {
    expect(getDataStatus({ ...metadata, mode: "mock" }, now)).toBe("mock");
    expect(canIssueFreshSignal({ ...metadata, mode: "mock" }, now)).toBe(false);
  });
  it("allows fresh live and delayed provenance, but not missing data", () => {
    expect(canIssueFreshSignal(metadata, now)).toBe(true);
    expect(getDataStatus({ ...metadata, mode: "delayed" }, now)).toBe("delayed");
    expect(getDataStatus(undefined, now)).toBe("missing");
    expect(canIssueFreshSignal(undefined, now)).toBe(false);
  });
  it("uses independent quote/daily/weekly/monthly staleness budgets", () => {
    for (const timeframe of ["quote", "daily", "weekly", "monthly"] as const) {
      const fresh = { ...metadata, timeframe, asOf: new Date(now - STALE_AFTER_MS[timeframe]).toISOString() };
      expect(getDataStatus(fresh, now)).toBe("live");
      expect(getDataStatus({ ...fresh, asOf: new Date(now - STALE_AFTER_MS[timeframe] - 1).toISOString() }, now)).toBe("stale");
    }
  });
  it("does not inherit an aged quote's stale flag into a valid monthly age budget", () => {
    const month = historyMetadata({ ...metadata, isStale: true }, "monthly", [bar("2026-10-01", 100)], now);
    expect(getDataStatus(month, now)).toBe("live");
    expect(getDataStatus(historyMetadata({ ...metadata, asOf: "invalid" }, "monthly", [bar("2026-10-01", 100)]), now)).toBe("error");
  });
  it("stale data and future timestamps cannot issue fresh signals", () => {
    expect(canIssueFreshSignal({ ...metadata, isStale: true }, now)).toBe(false);
    expect(getDataStatus({ ...metadata, asOf: "2026-12-01T00:00:00Z" }, now)).toBe("error");
    expect(canIssueFreshSignal({ ...metadata, asOf: "2026-12-01T00:00:00Z" }, now)).toBe(false);
  });
  it("loading and error states cannot be mistaken for live data", () => {
    expect(resolveDataStatus(metadata, null)).toBe("loading");
    expect(resolveDataStatus(metadata, now, true)).toBe("loading");
    expect(resolveDataStatus(metadata, now, true, "Provider failed")).toBe("error");
    expect(resolveDataStatus(metadata, now)).toBe("live");
  });
});

describe("Provider contracts", () => {
  it("mock provider returns raw histories and complete indicators agree with numeric summaries", async () => {
    const service = new MockApexLedgerService(null);
    const regime = await service.getMarketRegime();
    expect(regime.daily.ma50).toBe(regime.dailyBars.at(-1)?.ma50);
    expect(regime.daily.ma200).toBe(regime.dailyBars.at(-1)?.ma200);
    expect(regime.weekly.ma50).toBe(regime.weeklyBars.at(-1)?.ma50);
    expect(regime.weekly.ma200).toBe(regime.weeklyBars.at(-1)?.ma200);
    const history = await service.marketData.getOhlcv("AXON", "monthly");
    expect(history.metadata.mode).toBe("mock");
    expect(history.metadata.timeframe).toBe("monthly");
    expect(history.bars.at(-1)?.time).toBe("2026-10-01");
    expect(history.bars.at(-1)?.ma50).toBeUndefined();
    await expect(service.marketData.getQuote("NOT-IN-DEMO")).rejects.toThrow("No demo quote");
  });
  it("HTTP provider returns a timestamped live quote without generating fallback prices", async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ symbol: "AXON", price: 628.4, metadata })));
    vi.stubGlobal("fetch", fetchMock);
    const service = new HttpApexLedgerService("https://example.test");
    expect((await service.marketData.getQuote("AXON")).price).toBe(628.4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("HTTP errors propagate and never substitute a mock quote", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 })));
    const service = new HttpApexLedgerService("https://example.test");
    await expect(service.marketData.getQuote("AXON")).rejects.toThrow("503");
  });
  it("HTTP rejects missing provenance and preserves stale provider timestamps", async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ symbol: "AXON", price: 628.4 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ symbol: "AXON", price: 628.4, metadata: { ...metadata, asOf: "2026-01-01T00:00:00Z" } })));
    vi.stubGlobal("fetch", fetchMock);
    const service = new HttpApexLedgerService("https://example.test");
    await expect(service.marketData.getQuote("AXON")).rejects.toThrow("provenance");
    const stale = await service.marketData.getQuote("AXON");
    expect(stale.metadata.asOf).toBe("2026-01-01T00:00:00Z");
    expect(stale.metadata.isStale).toBe(true);
  });
  it("HTTP snapshots cannot promote stale or missing provenance to a fresh signal", async () => {
    const demo = new MockApexLedgerService(null);
    const candidate = await demo.getCandidate("AXON");
    if (!candidate) throw new Error("AXON demo fixture missing");
    vi.useFakeTimers(); vi.setSystemTime(now);
    const { dataMetadata: _metadata, ...missing } = candidate;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...candidate, technical: { ...candidate.technical, freshSignalEligible: true }, dataMetadata: { ...metadata, asOf: "2026-01-01T00:00:00Z" } })))
      .mockResolvedValueOnce(new Response(JSON.stringify(missing)));
    vi.stubGlobal("fetch", fetchMock);
    const service = new HttpApexLedgerService("https://example.test");
    expect((await service.getCandidate("AXON"))?.technical.freshSignalEligible).toBe(false);
    expect((await service.getCandidate("AXON"))?.technical.freshSignalEligible).toBe(false);
  });
});