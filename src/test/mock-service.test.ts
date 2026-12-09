import { afterEach, describe, expect, it } from "vitest";

import {
  MockApexLedgerService,
  getApexLedgerService,
  resetApexLedgerService,
  setApexLedgerService,
  type ApexLedgerService,
} from "@/services";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("Centralized Services Layer (MockApexLedgerService)", () => {
  afterEach(() => {
    resetApexLedgerService();
  });

  it("filters by market regime and separates scan execution from the quote timestamp", async () => {
    const storage = createMemoryStorage();
    const service = new MockApexLedgerService(storage);

    const bullScreener = await service.getScreenerSnapshot();
    expect(bullScreener.regime).toBe("bull");
    expect(bullScreener.candidates.every((c) => c.technical.direction === "long")).toBe(true);

    await service.setSimulatedRegime("bear");
    const bearScreener = await service.getScreenerSnapshot();
    expect(bearScreener.regime).toBe("bear");
    expect(bearScreener.candidates.length).toBeGreaterThan(0);
    expect(bearScreener.candidates.every((c) => c.technical.direction === "short")).toBe(true);
    expect(bearScreener.candidates.map((c) => c.relativeStrength.composite)).toEqual(
      [...bearScreener.candidates.map((c) => c.relativeStrength.composite)].sort((a, b) => a - b),
    );

    await service.setSimulatedRegime("bull");
    const reRankedBull = await service.getScreenerSnapshot();
    expect(reRankedBull.candidates.map((c) => c.relativeStrength.composite)).toEqual(
      [...reRankedBull.candidates.map((c) => c.relativeStrength.composite)].sort((a, b) => b - a),
    );

    const beforeScan = (await service.getMarketRegime()).lastUpdated;
    const pricesBefore = (await service.getPortfolio()).positions.map((position) => position.currentPrice);
    const scanResult = await service.triggerEodScan();
    expect(scanResult.regime.lastUpdated).toBe(beforeScan);
    expect(scanResult.regime.lastScanAt).not.toBe("2026-11-27T21:15:00.000Z");
    expect((await service.getPortfolio()).positions.map((position) => position.currentPrice)).toEqual(pricesBefore);
    await service.triggerEodScan();
    expect((await service.getPortfolio()).positions.map((position) => position.currentPrice)).toEqual(pricesBefore);
  });

  it("persists manual checklist, tags, notes, and watchlist status across reloads", async () => {
    const storage = createMemoryStorage();
    const service1 = new MockApexLedgerService(storage);

    const updated = await service1.updateCandidateReview("ALAB", {
      reviewStatus: "watchlist",
      tags: ["AI Interconnect", "Verified Base"],
      notes: "Strong volume expansion above $117.50.",
      checklist: {
        weeklyTrendClean: true,
        rsLeadershipConfirmed: true,
        tightConsolidationBase: true,
        volumeConfirmation: true,
        cleanOverheadStructure: true,
      },
    });
    expect(updated.reviewStatus).toBe("watchlist");

    // Simulate fresh page reload reading from the same storage
    const service2 = new MockApexLedgerService(storage);
    const reloaded = await service2.getCandidate("ALAB");
    expect(reloaded?.reviewStatus).toBe("watchlist");
    expect(reloaded?.tags).toContain("Verified Base");
    expect(reloaded?.checklist.volumeConfirmation).toBe(true);
  });

  it("persists portfolio CRUD and keeps an emptied portfolio empty on reload", async () => {
    const storage = createMemoryStorage();
    const service1 = new MockApexLedgerService(storage);

    const added = await service1.addPosition({
      symbol: "AXON",
      name: "Axon Enterprise",
      direction: "long",
      entryPrice: 625,
      shares: 50,
      initialStopLoss: 575,
    });

    const trailed = await service1.updateTrailingStop(added.id, 635);
    expect(trailed.trailingStop).toBe(635);

    const current = await service1.getPortfolio();
    for (const pos of current.positions) {
      await service1.closePosition(pos.id);
    }

    const service2 = new MockApexLedgerService(storage);
    const reloadedPortfolio = await service2.getPortfolio();
    expect(reloadedPortfolio.positions).toHaveLength(0);
  });

  it("raises trailing-stop and regime-change alerts and acknowledges only the regime change", async () => {
    const service = new MockApexLedgerService(createMemoryStorage());
    const position = await service.addPosition({
      symbol: "TEST",
      name: "Test Leader",
      direction: "long",
      entryPrice: 100,
      shares: 10,
      initialStopLoss: 90,
    });
    await service.updateTrailingStop(position.id, 110);
    await service.setSimulatedRegime("bear");

    const alerts = await service.getDecisionAlerts();
    expect(alerts.find((alert) => alert.id === `trailing-stop-${position.id}`)?.severity).toBe(
      "critical",
    );
    expect(alerts.some((alert) => alert.id === "regime-change")).toBe(true);

    await service.acknowledgeRegimeChange();
    const remaining = await service.getDecisionAlerts();
    expect(remaining.some((alert) => alert.id === "regime-change")).toBe(false);
    expect(remaining.some((alert) => alert.id === `trailing-stop-${position.id}`)).toBe(true);
  });

  it("warns about conflicting timeframes during a Sideways regime", async () => {
    const service = new MockApexLedgerService(createMemoryStorage());
    await service.setSimulatedRegime("sideways");
    const alerts = await service.getDecisionAlerts();
    expect(alerts.some((alert) => alert.id === "regime-mixed")).toBe(true);
  });

  it("allows swapping the active service implementation through the registry", () => {
    const custom = new MockApexLedgerService(null) as ApexLedgerService;
    setApexLedgerService(custom);
    expect(getApexLedgerService()).toBe(custom);
  });

  it("migrates incomplete-window indicators without losing notes, tags or position prices", async () => {
    const storage = createMemoryStorage();
    const service = new MockApexLedgerService(null);
    const candidate = await service.getCandidate("AXON");
    expect(candidate).not.toBeNull();
    if (!candidate) throw new Error("AXON demo fixture missing");
    const portfolio = await service.getPortfolio();
    storage.setItem("apexledger.mock.state.v1", JSON.stringify({
      initialized: true, candidates: [{ ...candidate, notes: "Keep this review", tags: ["Reviewed"],
        dailyBars: candidate.dailyBars.slice(-105).map((bar) => ({ ...bar, ma200: 1 })),
        weeklyBars: candidate.weeklyBars.slice(-72),
      }], settings: portfolio.settings, positions: portfolio.positions,
    }));
    const migrated = new MockApexLedgerService(storage);
    const reloaded = await migrated.getCandidate("AXON");
    expect(reloaded?.notes).toBe("Keep this review");
    expect(reloaded?.tags).toEqual(["Reviewed"]);
    expect(reloaded?.dailyBars).toHaveLength(1300);
    expect(reloaded?.weeklyBars.length).toBeGreaterThanOrEqual(200);
    expect(reloaded?.dailyBars[198]?.ma200).toBeUndefined();
    expect(reloaded?.dailyBars[199]?.ma200).toBeGreaterThan(1);
    expect((await migrated.getPortfolio()).positions.map((position) => position.currentPrice))
      .toEqual(portfolio.positions.map((position) => position.currentPrice));
    const quote = await migrated.marketData.getQuote("AXON");
    expect(quote.metadata.mode).toBe("mock");
    const rawHistory = await migrated.marketData.getOhlcv("AXON", "daily");
    expect(rawHistory.bars.at(-1)?.ma200).toBeUndefined();
    await migrated.triggerEodScan();
    const persisted = JSON.parse(storage.getItem("apexledger.mock.state.v1") ?? "{}") as { candidates: Array<{ dailyBars: Array<{ ma200?: number }> }> };
    expect(persisted.candidates[0]?.dailyBars.at(-1)?.ma200).toBeUndefined();
  });
});