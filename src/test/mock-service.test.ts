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

  it("filters candidates by active market regime and updates timestamp on EOD scan", async () => {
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

    const beforeScan = (await service.getMarketRegime()).lastUpdated;
    const scanResult = await service.triggerEodScan();
    expect(scanResult.regime.lastUpdated).not.toBe(beforeScan);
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

  it("allows swapping the active service implementation through the registry", () => {
    const custom = new MockApexLedgerService(null) as ApexLedgerService;
    setApexLedgerService(custom);
    expect(getApexLedgerService()).toBe(custom);
  });
});