import type { ManualReviewEntry, ManualReviewInput, SignalKey } from "./types";

const STATUSES = ["pass", "fail", "unknown"] as const;

/** Append-only: returns a new history with the entry added; earlier entries are never edited. */
export function appendReview(history: readonly ManualReviewEntry[], input: ManualReviewInput, now: string, id: string): ManualReviewEntry[] {
  const reason = input.reason.trim();
  const symbol = input.symbol.trim().toUpperCase();
  if (!symbol) throw new Error("Symbol is required.");
  if (!STATUSES.includes(input.status)) throw new Error("Status must be Pass, Fail or Unknown.");
  if (!reason) throw new Error("A reason note is required for every manual review.");
  if (!Number.isFinite(Date.parse(now))) throw new Error("Review timestamp is invalid.");
  const entry: ManualReviewEntry = { id, symbol, signal: input.signal, status: input.status, reason,
    reviewer: input.reviewer?.trim() || "Local reviewer", createdAt: now };
  return [...history, entry];
}

export function reviewHistory(history: readonly ManualReviewEntry[], symbol: string, signal: SignalKey): ManualReviewEntry[] {
  const s = symbol.toUpperCase();
  return [...history].reverse().filter((e) => e.symbol === s && e.signal === signal).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function latestReview(history: readonly ManualReviewEntry[], symbol: string, signal: SignalKey): ManualReviewEntry | null {
  return reviewHistory(history, symbol, signal)[0] ?? null;
}
