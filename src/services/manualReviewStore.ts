import { appendReview, type ManualReviewEntry, type ManualReviewInput } from "@/domain";

const KEY = "apexledger.manualReviews.v1";
/** Local review history is independent of market provider and computed data. */
export class ManualReviewStore {
  private memory: ManualReviewEntry[] = [];
  constructor(private readonly suppliedStorage?: Storage | null) {}
  private storage(): Storage | null {
    return this.suppliedStorage !== undefined ? this.suppliedStorage : typeof window !== "undefined" ? window.localStorage : null;
  }
  read(symbol?: string): ManualReviewEntry[] {
    const storage = this.storage();
    const raw = storage?.getItem(KEY);
    const all: unknown = raw ? JSON.parse(raw) : this.memory;
    if (!Array.isArray(all)) throw new Error("Manual review history is unreadable; no history was replaced.");
    const entries = all as ManualReviewEntry[];
    return structuredClone(symbol ? entries.filter((e) => e.symbol === symbol.toUpperCase()) : entries);
  }
  append(input: ManualReviewInput): ManualReviewEntry {
    const next = appendReview(this.read(), input, new Date().toISOString(), crypto.randomUUID());
    const storage = this.storage();
    if (storage) storage.setItem(KEY, JSON.stringify(next));
    else this.memory = next;
    const entry = next.at(-1);
    if (!entry) throw new Error("Review was not recorded.");
    return structuredClone(entry);
  }
}
