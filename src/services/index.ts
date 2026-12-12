import { queryOptions } from "@tanstack/react-query";

import { ManualReviewStore } from "./manualReviewStore";
import { buildDecisionAlerts, classifyMarketRegime, sortCandidatesForRegime } from "@/domain";
import { MockApexLedgerService } from "./mockService";
import { aggregateClosedBars, calculateMovingAverages, stripIndicators } from "./indicators";
import { canIssueFreshSignal, getDataStatus, validateHistory, validateQuote } from "./marketData";
import type {
  AccountSettings,
  ApexLedgerService,
  CandidateReviewUpdate,
  DataHealthRow,
  DecisionAlert,
  ManualReviewEntry,
  ManualReviewInput,
  MarketRegimeSnapshot,
  MarketDataProvider,
  MarketQuote,
  MarketHistory,
  NewPositionInput,
  PortfolioPosition,
  PortfolioSnapshot,
  ScreenerFilters,
  ScreenerSnapshot,
  StockCandidate,
} from "./types";

export * from "@/domain";
export { MockApexLedgerService } from "./mockService";

/**
 * Ready-to-connect HTTP adapter targeting a Python/yfinance ApexLedger API.
 * Swap in via setApexLedgerService(new HttpApexLedgerService(apiBaseUrl))
 * or by setting VITE_APEXLEDGER_API_URL in the environment.
 */
export class HttpApexLedgerService implements ApexLedgerService {
  readonly mode = "http" as const;
  private readonly reviews = new ManualReviewStore();
  readonly marketData: MarketDataProvider = {
    getQuote: async (symbol) => {
      const quote = validateQuote(await this.request<MarketQuote>(`/api/market-data/${encodeURIComponent(symbol)}/quote`));
      if (quote.symbol.toUpperCase() !== symbol.toUpperCase()) throw new Error("Provider returned the wrong quote symbol.");
      return quote;
    },
    getOhlcv: async (symbol, timeframe) => {
      const history = validateHistory(await this.request<MarketHistory>(`/api/market-data/${encodeURIComponent(symbol)}/ohlcv?timeframe=${timeframe}`));
      if (history.symbol.toUpperCase() !== symbol.toUpperCase() || history.metadata.timeframe !== timeframe) throw new Error("Provider returned the wrong history symbol or timeframe.");
      return { ...history, bars: stripIndicators(history.bars) };
    },
  };
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      ...init,
    });
    if (!res.ok) {
      throw new Error(`Source: ${this.baseUrl} · As of: unknown · Reason: ApexLedger API ${res.status}: ${await res.text()}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async getMarketRegime(): Promise<MarketRegimeSnapshot> {
    const snapshot = await this.request<MarketRegimeSnapshot>("/api/regime");
    return this.prepareRegime(snapshot);
  }

  async triggerEodScan(): Promise<{ regime: MarketRegimeSnapshot; screener: ScreenerSnapshot }> {
    const result = await this.request<{ regime: MarketRegimeSnapshot; screener: ScreenerSnapshot }>("/api/scan/eod", { method: "POST" });
    return { regime: this.prepareRegime(result.regime), screener: {
      ...result.screener, candidates: sortCandidatesForRegime(result.screener.candidates.filter((c) => c.technical.direction === "long").map((item) => this.prepareCandidate(item)), result.screener.regime),
    } };
  }

  async getScreenerSnapshot(filters?: ScreenerFilters): Promise<ScreenerSnapshot> {
    const params = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v !== undefined && v !== "" && v !== "all") params.set(k, String(v));
      }
    }
    const qs = params.toString();
    const snapshot = await this.request<ScreenerSnapshot>(`/api/screener${qs ? `?${qs}` : ""}`);
    return { ...snapshot, candidates: sortCandidatesForRegime(snapshot.candidates.filter((item) => item.technical.direction === "long").map((item) => this.prepareCandidate(item)), snapshot.regime) };
  }

  async getCandidate(symbol: string): Promise<StockCandidate | null> {
    const item = await this.request<StockCandidate | null>(`/api/candidates/${encodeURIComponent(symbol)}`);
    return item ? this.prepareCandidate(item) : null;
  }

  private prepareCandidate(item: StockCandidate): StockCandidate {
    const status = getDataStatus(item.dataMetadata);
    return { ...item, technical: { ...item.technical, stage: "unknown",
      freshSignalEligible: canIssueFreshSignal(item.dataMetadata),
    }, ...(item.dataMetadata ? { dataMetadata: { ...item.dataMetadata, isStale: status === "stale" } } : {}), dailyBars: calculateMovingAverages(item.dailyBars),
      weeklyBars: calculateMovingAverages(item.weeklyBars),
      monthlyBars: item.dataMetadata ? aggregateClosedBars(item.dailyBars, "monthly", item.dataMetadata.asOf) : [],
    };
  }

  private prepareRegime(snapshot: MarketRegimeSnapshot): MarketRegimeSnapshot {
    const dailyBars = calculateMovingAverages(snapshot.dailyBars);
    const weeklyBars = calculateMovingAverages(snapshot.weeklyBars);
    const dailyLast = dailyBars.at(-1);
    const weeklyLast = weeklyBars.at(-1);
    return { ...snapshot, ...classifyMarketRegime(snapshot.weekly, snapshot.daily), dailyBars, weeklyBars,
      monthlyBars: snapshot.dataMetadata ? stripIndicators(aggregateClosedBars(snapshot.dailyBars, "monthly", snapshot.dataMetadata.asOf)) : [],
      daily: { ...snapshot.daily, price: dailyLast?.close ?? snapshot.daily.price,
        ma50: dailyLast?.ma50 ?? Number.NaN, ma200: dailyLast?.ma200 ?? Number.NaN },
      weekly: { ...snapshot.weekly, price: weeklyLast?.close ?? snapshot.weekly.price,
        ma50: weeklyLast?.ma50 ?? Number.NaN, ma200: weeklyLast?.ma200 ?? Number.NaN },
    };
  }

  async updateCandidateReview(symbol: string, update: CandidateReviewUpdate): Promise<StockCandidate> {
    const result = await this.request<StockCandidate>(`/api/candidates/${encodeURIComponent(symbol)}/review`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });
    return this.prepareCandidate(result);
  }

  async getDecisionAlerts(): Promise<DecisionAlert[]> {
    const [regime, portfolio] = await Promise.all([this.getMarketRegime(), this.getPortfolio()]);
    return buildDecisionAlerts(regime, portfolio.positions);
  }

  acknowledgeRegimeChange(): Promise<void> {
    return this.request<void>("/api/alerts/regime-change/acknowledge", { method: "POST" });
  }

  getPortfolio(): Promise<PortfolioSnapshot> {
    return this.request<PortfolioSnapshot>("/api/portfolio");
  }

  updateAccountSettings(settings: Partial<AccountSettings>): Promise<AccountSettings> {
    return this.request<AccountSettings>("/api/portfolio/settings", {
      method: "PATCH",
      body: JSON.stringify(settings),
    });
  }

  addPosition(input: NewPositionInput): Promise<PortfolioPosition> {
    if (input.direction === "short") return Promise.reject(new Error("Short side — not approved (D-013)"));
    return this.request<PortfolioPosition>("/api/portfolio/positions", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateTrailingStop(positionId: string, trailingStop: number): Promise<PortfolioPosition> {
    return this.request<PortfolioPosition>(
      `/api/portfolio/positions/${encodeURIComponent(positionId)}/trailing-stop`,
      { method: "PATCH", body: JSON.stringify({ trailingStop }) },
    );
  }

  closePosition(positionId: string): Promise<void> {
    return this.request<void>(`/api/portfolio/positions/${encodeURIComponent(positionId)}`, {
      method: "DELETE",
    });
  }

  getManualReviews(symbol?: string): Promise<ManualReviewEntry[]> {
    return Promise.resolve(this.reviews.read(symbol));
  }

  appendManualReview(input: ManualReviewInput): Promise<ManualReviewEntry> {
    return Promise.resolve(this.reviews.append(input));
  }

  getDataHealth(): Promise<DataHealthRow[]> {
    return this.request<DataHealthRow[]>("/api/data-health");
  }
}

let activeService: ApexLedgerService | null = null;

export function getApexLedgerService(): ApexLedgerService {
  if (!activeService) {
    const configuredUrl =
      typeof import.meta !== "undefined" && import.meta.env
        ? import.meta.env["VITE_APEXLEDGER_API_URL"]
        : undefined;
    activeService =
      typeof configuredUrl === "string" && configuredUrl.trim().length > 0
        ? new HttpApexLedgerService(configuredUrl.trim())
        : new MockApexLedgerService();
  }
  return activeService;
}

export function setApexLedgerService(service: ApexLedgerService): void {
  activeService = service;
}

export function resetApexLedgerService(): void {
  activeService = null;
}

export const apexQueryKeys = {
  regime: ["apexledger", "regime"] as const,
  screener: (filters?: ScreenerFilters) => ["apexledger", "screener", filters ?? {}] as const,
  candidate: (symbol: string) => ["apexledger", "candidate", symbol] as const,
  alerts: ["apexledger", "alerts"] as const,
  portfolio: ["apexledger", "portfolio"] as const,
  manualReviews: (symbol?: string) => ["apexledger", "manual-reviews", symbol ?? "all"] as const,
  dataHealth: ["apexledger", "data-health"] as const,
};

export const regimeQueryOptions = () =>
  queryOptions({
    queryKey: apexQueryKeys.regime,
    queryFn: () => getApexLedgerService().getMarketRegime(),
  });

export const screenerQueryOptions = (filters?: ScreenerFilters) =>
  queryOptions({
    queryKey: apexQueryKeys.screener(filters),
    queryFn: () => getApexLedgerService().getScreenerSnapshot(filters),
  });

export const candidateQueryOptions = (symbol: string) =>
  queryOptions({
    queryKey: apexQueryKeys.candidate(symbol),
    queryFn: () => getApexLedgerService().getCandidate(symbol),
  });

export const alertsQueryOptions = () =>
  queryOptions({
    queryKey: apexQueryKeys.alerts,
    queryFn: () => getApexLedgerService().getDecisionAlerts(),
  });

export const portfolioQueryOptions = () =>
  queryOptions({
    queryKey: apexQueryKeys.portfolio,
    queryFn: () => getApexLedgerService().getPortfolio(),
  });

export const manualReviewsQueryOptions = (symbol?: string) =>
  queryOptions({
    queryKey: apexQueryKeys.manualReviews(symbol),
    queryFn: () => getApexLedgerService().getManualReviews(symbol),
  });

export const dataHealthQueryOptions = () =>
  queryOptions({
    queryKey: apexQueryKeys.dataHealth,
    queryFn: () => getApexLedgerService().getDataHealth(),
  });
