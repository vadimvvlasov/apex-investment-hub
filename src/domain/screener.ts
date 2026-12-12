import { sortCandidatesForRegime } from "./rules";
import type { MarketRegimeState, ScreenerFilters, StockCandidate } from "./types";

/** Short side is not approved, so candidate views always stay on the long side. */
export function filterAndRankCandidates(candidates: StockCandidate[], regime: MarketRegimeState, filters: ScreenerFilters = {}): StockCandidate[] {
  const q = filters.query?.trim().toLowerCase() ?? "";
  const list = candidates.filter((c) => {
    if (c.technical.direction !== "long") return false;
    if (filters.reviewStatus && filters.reviewStatus !== "all" && c.reviewStatus !== filters.reviewStatus) return false;
    if (filters.exchange && filters.exchange !== "all" && c.exchange !== filters.exchange) return false;
    if (filters.marketCapTier && filters.marketCapTier !== "all" && c.marketCapTier !== filters.marketCapTier) return false;
    if (q && ![c.symbol, c.name, c.sector, ...c.tags].some((v) => v.toLowerCase().includes(q))) return false;
    return true;
  });
  return sortCandidatesForRegime(list, regime, filters.sortBy, filters.sortDir);
}

export function candidateCounts(candidates: StockCandidate[]) {
  return { all: candidates.length, watchlist: candidates.filter((c) => c.reviewStatus === "watchlist").length };
}
