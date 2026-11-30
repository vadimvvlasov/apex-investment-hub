import {
  DEFAULT_RISK_PCT,
  TARGET_MAX_POSITIONS,
  TARGET_MIN_POSITIONS,
  buildDecisionAlerts,
  passesStage1Liquidity,
  passesStage2QualityGate,
  sortCandidatesForRegime,
} from "./domain";
import {
  INITIAL_ACCOUNT_SETTINGS,
  INITIAL_CANDIDATES,
  INITIAL_POSITIONS,
  buildMarketRegimeSnapshot,
} from "./mockData";
import type {
  AccountSettings,
  ApexLedgerService,
  CandidateReviewUpdate,
  DecisionAlert,
  MarketRegimeSnapshot,
  MarketRegimeState,
  NewPositionInput,
  PortfolioPosition,
  PortfolioSnapshot,
  ScreenerFilters,
  ScreenerSnapshot,
  ScreeningFunnelMetrics,
  StockCandidate,
} from "./types";

const STORAGE_KEY = "apexledger.mock.state.v1";

interface PersistedMockState {
  initialized: true;
  regimeState: MarketRegimeState;
  previousRegimeState: MarketRegimeState | null;
  regimeChangedAt: string | null;
  lastScanAt: string;
  scanCounter: number;
  candidates: StockCandidate[];
  settings: AccountSettings;
  positions: PortfolioPosition[];
}

function cloneDefaultState(): PersistedMockState {
  return {
    initialized: true,
    regimeState: "bull",
    previousRegimeState: null,
    regimeChangedAt: null,
    lastScanAt: "2026-11-27T21:15:00.000Z",
    scanCounter: 1,
    candidates: structuredClone(INITIAL_CANDIDATES),
    settings: { ...INITIAL_ACCOUNT_SETTINGS },
    positions: structuredClone(INITIAL_POSITIONS),
  };
}

export class MockApexLedgerService implements ApexLedgerService {
  readonly mode = "mock" as const;
  private state: PersistedMockState;
  private readonly storage: Storage | null;
  private hydrated = false;

  constructor(storage?: Storage | null) {
    this.storage =
      storage !== undefined
        ? storage
        : typeof window !== "undefined" && typeof window.localStorage !== "undefined"
          ? window.localStorage
          : null;
    if (storage !== undefined) {
      this.state = this.loadState();
      this.hydrated = true;
    } else {
      this.state = cloneDefaultState();
    }
  }

  hydrateFromStorage(): boolean {
    if (this.hydrated || !this.storage) return false;
    this.hydrated = true;
    const raw = this.storage.getItem(STORAGE_KEY);
    if (!raw) return false;
    this.state = this.loadState();
    return true;
  }

  private ensureHydrated(): void {
    if (!this.hydrated && this.storage) {
      this.hydrateFromStorage();
    }
  }

  private loadState(): PersistedMockState {
    if (!this.storage) return cloneDefaultState();
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefaultState();
      const parsed = JSON.parse(raw) as Partial<PersistedMockState>;
      if (parsed.initialized !== true || !Array.isArray(parsed.candidates)) {
        return cloneDefaultState();
      }
      return {
        initialized: true,
        regimeState: parsed.regimeState ?? "bull",
        previousRegimeState: parsed.previousRegimeState ?? null,
        regimeChangedAt: parsed.regimeChangedAt ?? null,
        lastScanAt: parsed.lastScanAt ?? "2026-11-27T21:15:00.000Z",
        scanCounter: parsed.scanCounter ?? 1,
        candidates: parsed.candidates,
        settings: {
          accountEquity: parsed.settings?.accountEquity ?? INITIAL_ACCOUNT_SETTINGS.accountEquity,
          defaultRiskPct: parsed.settings?.defaultRiskPct ?? DEFAULT_RISK_PCT,
          targetMinPositions: parsed.settings?.targetMinPositions ?? TARGET_MIN_POSITIONS,
          targetMaxPositions: parsed.settings?.targetMaxPositions ?? TARGET_MAX_POSITIONS,
        },
        positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      };
    } catch {
      return cloneDefaultState();
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors in restricted browser contexts
    }
  }

  private computeFunnel(): ScreeningFunnelMetrics {
    const regime = this.state.regimeState;
    const eligible = this.state.candidates.filter(
      (c) => passesStage1Liquidity(c) && passesStage2QualityGate(c.fundamentals),
    );
    const regimeMatched =
      regime === "sideways"
        ? []
        : eligible.filter((c) =>
            regime === "bull" ? c.technical.direction === "long" : c.technical.direction === "short",
          );
    const watchlistCount = regimeMatched.filter((c) => c.reviewStatus === "watchlist").length;

    return {
      universeTotal: 8142,
      stage1LiquidityPassed: 2184,
      stage2QualityPassed: 186,
      stage3TechnicalMatched: regimeMatched.length,
      stage4WatchlistApproved: watchlistCount,
      lastScanAt: this.state.lastScanAt,
    };
  }

  async getMarketRegime(): Promise<MarketRegimeSnapshot> {
    return buildMarketRegimeSnapshot(this.state.regimeState, this.state.lastScanAt);
  }

  async setSimulatedRegime(state: MarketRegimeState): Promise<MarketRegimeSnapshot> {
    this.ensureHydrated();
    if (this.state.regimeState !== state) {
      this.state.previousRegimeState = this.state.regimeState;
      this.state.regimeChangedAt = new Date().toISOString();
    }
    this.state.regimeState = state;
    this.persist();
    return buildMarketRegimeSnapshot(this.state.regimeState, this.state.lastScanAt);
  }

  async triggerEodScan(): Promise<{ regime: MarketRegimeSnapshot; screener: ScreenerSnapshot }> {
    this.ensureHydrated();
    this.state.scanCounter += 1;
    this.state.lastScanAt = new Date().toISOString();
    // Apply subtle deterministic EOD price tick on active positions to reflect fresh market close
    const sign = this.state.scanCounter % 2 === 0 ? 1 : -1;
    this.state.positions = this.state.positions.map((p, idx) => {
      const deltaPct = ((idx + 1) * 0.0025) * sign;
      return {
        ...p,
        currentPrice: Number(Math.max(1, p.currentPrice * (1 + deltaPct)).toFixed(2)),
      };
    });
    this.persist();
    const [regime, screener] = await Promise.all([
      this.getMarketRegime(),
      this.getScreenerSnapshot(),
    ]);
    return { regime, screener };
  }

  async getScreenerSnapshot(filters?: ScreenerFilters): Promise<ScreenerSnapshot> {
    const regime = this.state.regimeState;
    let list = this.state.candidates.filter(
      (c) => passesStage1Liquidity(c) && passesStage2QualityGate(c.fundamentals),
    );

    if (filters?.direction && filters.direction !== "all") {
      list = list.filter((c) => c.technical.direction === filters.direction);
    } else if (regime === "bull") {
      list = list.filter((c) => c.technical.direction === "long");
    } else if (regime === "bear") {
      list = list.filter((c) => c.technical.direction === "short");
    }

    if (filters?.stage && filters.stage !== "all") {
      list = list.filter((c) => c.technical.stage === filters.stage);
    }
    if (filters?.reviewStatus && filters.reviewStatus !== "all") {
      list = list.filter((c) => c.reviewStatus === filters.reviewStatus);
    }
    if (filters?.exchange && filters.exchange !== "all") {
      list = list.filter((c) => c.exchange === filters.exchange);
    }
    if (filters?.marketCapTier && filters.marketCapTier !== "all") {
      list = list.filter((c) => c.marketCapTier === filters.marketCapTier);
    }
    if (filters?.query && filters.query.trim().length > 0) {
      const q = filters.query.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.symbol.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.sector.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }

    const sortBy = filters?.sortBy ?? "compositeRs";
    list = sortCandidatesForRegime(list, regime, sortBy, filters?.sortDir);

    return {
      regime,
      funnel: this.computeFunnel(),
      candidates: structuredClone(list),
    };
  }

  async getCandidate(symbol: string): Promise<StockCandidate | null> {
    const found = this.state.candidates.find(
      (c) => c.symbol.toUpperCase() === symbol.toUpperCase(),
    );
    return found ? structuredClone(found) : null;
  }

  async updateCandidateReview(
    symbol: string,
    update: CandidateReviewUpdate,
  ): Promise<StockCandidate> {
    this.ensureHydrated();
    const idx = this.state.candidates.findIndex(
      (c) => c.symbol.toUpperCase() === symbol.toUpperCase(),
    );
    const existing = idx >= 0 ? this.state.candidates[idx] : undefined;
    if (!existing) {
      throw new Error(`Candidate ${symbol} not found`);
    }

    const updated: StockCandidate = {
      ...existing,
      reviewStatus: update.reviewStatus ?? existing.reviewStatus,
      checklist: update.checklist ? { ...update.checklist } : existing.checklist,
      tags: update.tags ? [...update.tags] : existing.tags,
      notes: update.notes !== undefined ? update.notes : existing.notes,
    };
    this.state.candidates[idx] = updated;
    this.persist();
    return structuredClone(updated);
  }

  async getDecisionAlerts(): Promise<DecisionAlert[]> {
    this.ensureHydrated();
    const regime = await this.getMarketRegime();
    return buildDecisionAlerts(
      regime,
      this.state.positions,
      this.state.previousRegimeState,
      this.state.regimeChangedAt,
    );
  }

  async acknowledgeRegimeChange(): Promise<void> {
    this.ensureHydrated();
    this.state.previousRegimeState = null;
    this.state.regimeChangedAt = null;
    this.persist();
  }

  async getPortfolio(): Promise<PortfolioSnapshot> {
    return {
      settings: { ...this.state.settings },
      positions: structuredClone(this.state.positions),
    };
  }

  async updateAccountSettings(settings: Partial<AccountSettings>): Promise<AccountSettings> {
    this.ensureHydrated();
    if (settings.accountEquity !== undefined) {
      if (!Number.isFinite(settings.accountEquity) || settings.accountEquity <= 0) {
        throw new Error("Account equity must be greater than zero.");
      }
      this.state.settings.accountEquity = Number(settings.accountEquity.toFixed(2));
    }
    if (settings.defaultRiskPct !== undefined) {
      if (
        !Number.isFinite(settings.defaultRiskPct) ||
        settings.defaultRiskPct <= 0 ||
        settings.defaultRiskPct > 10
      ) {
        throw new Error("Default risk % must be between 0.1 and 10.");
      }
      this.state.settings.defaultRiskPct = Number(settings.defaultRiskPct.toFixed(2));
    }
    this.persist();
    return { ...this.state.settings };
  }

  async addPosition(input: NewPositionInput): Promise<PortfolioPosition> {
    this.ensureHydrated();
    const symbol = input.symbol.trim().toUpperCase();
    if (!symbol) throw new Error("Ticker symbol is required.");
    if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
      throw new Error("Entry price must be positive.");
    }
    if (!Number.isFinite(input.shares) || input.shares < 1) {
      throw new Error("Share count must be at least 1.");
    }
    if (!Number.isFinite(input.initialStopLoss) || input.initialStopLoss <= 0) {
      throw new Error("Initial stop-loss must be positive.");
    }
    if (input.direction === "long" && input.initialStopLoss >= input.entryPrice) {
      throw new Error("Long initial stop-loss must be below entry price.");
    }
    if (input.direction === "short" && input.initialStopLoss <= input.entryPrice) {
      throw new Error("Short initial stop-loss must be above entry price.");
    }

    const today = new Date().toISOString().slice(0, 10);
    const position: PortfolioPosition = {
      id: `pos-${symbol.toLowerCase()}-${Date.now()}`,
      symbol,
      name: input.name.trim() || symbol,
      direction: input.direction,
      entryDate: today,
      entryPrice: Number(input.entryPrice.toFixed(2)),
      currentPrice: Number(input.entryPrice.toFixed(2)),
      shares: Math.floor(input.shares),
      initialStopLoss: Number(input.initialStopLoss.toFixed(2)),
      trailingStop: Number((input.trailingStop ?? input.initialStopLoss).toFixed(2)),
      notes: input.notes?.trim() ?? "",
    };

    this.state.positions = [position, ...this.state.positions];
    this.persist();
    return structuredClone(position);
  }

  async updateTrailingStop(positionId: string, trailingStop: number): Promise<PortfolioPosition> {
    this.ensureHydrated();
    if (!Number.isFinite(trailingStop) || trailingStop <= 0) {
      throw new Error("Trailing stop must be greater than $0.");
    }
    const idx = this.state.positions.findIndex((p) => p.id === positionId);
    const existing = idx >= 0 ? this.state.positions[idx] : undefined;
    if (!existing) throw new Error("Position not found.");

    const updated: PortfolioPosition = {
      ...existing,
      trailingStop: Number(trailingStop.toFixed(2)),
    };
    this.state.positions[idx] = updated;
    this.persist();
    return structuredClone(updated);
  }

  async closePosition(positionId: string): Promise<void> {
    this.ensureHydrated();
    this.state.positions = this.state.positions.filter((p) => p.id !== positionId);
    this.persist();
  }
}