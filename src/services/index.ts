import { queryOptions } from "@tanstack/react-query";

import { MockApexLedgerService } from "./mockService";
import type {
  AccountSettings,
  ApexLedgerService,
  CandidateReviewUpdate,
  DecisionAlert,
  MarketRegimeSnapshot,
  NewPositionInput,
  PortfolioPosition,
  PortfolioSnapshot,
  ScreenerFilters,
  ScreenerSnapshot,
  StockCandidate,
} from "./types";

export * from "./types";
export * from "./domain";
export { MockApexLedgerService } from "./mockService";

/**
 * Ready-to-connect HTTP adapter targeting a Python/yfinance ApexLedger API.
 * Swap in via setApexLedgerService(new HttpApexLedgerService(apiBaseUrl))
 * or by setting VITE_APEXLEDGER_API_URL in the environment.
 */
export class HttpApexLedgerService implements ApexLedgerService {
  readonly mode = "http" as const;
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
      throw new Error(`ApexLedger API ${res.status}: ${await res.text()}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  getMarketRegime(): Promise<MarketRegimeSnapshot> {
    return this.request<MarketRegimeSnapshot>("/api/regime");
  }

  triggerEodScan(): Promise<{ regime: MarketRegimeSnapshot; screener: ScreenerSnapshot }> {
    return this.request("/api/scan/eod", { method: "POST" });
  }

  getScreenerSnapshot(filters?: ScreenerFilters): Promise<ScreenerSnapshot> {
    const params = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v !== undefined && v !== "" && v !== "all") params.set(k, String(v));
      }
    }
    const qs = params.toString();
    return this.request<ScreenerSnapshot>(`/api/screener${qs ? `?${qs}` : ""}`);
  }

  getCandidate(symbol: string): Promise<StockCandidate | null> {
    return this.request<StockCandidate | null>(`/api/candidates/${encodeURIComponent(symbol)}`);
  }

  updateCandidateReview(symbol: string, update: CandidateReviewUpdate): Promise<StockCandidate> {
    return this.request<StockCandidate>(`/api/candidates/${encodeURIComponent(symbol)}/review`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });
  }

  getDecisionAlerts(): Promise<DecisionAlert[]> {
    return this.request<DecisionAlert[]>("/api/alerts");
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