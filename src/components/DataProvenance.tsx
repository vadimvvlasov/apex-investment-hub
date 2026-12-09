import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { resolveDataStatus, type MarketDataMetadata } from "@/services";

interface DataProvenanceProps {
  metadata?: MarketDataMetadata | undefined;
  compact?: boolean;
  loading?: boolean;
  error?: string | undefined;
}

export function DataProvenance({ metadata, compact = false, loading = false, error }: DataProvenanceProps) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const status = resolveDataStatus(metadata, now, loading, error);
  const timestamp = metadata?.asOf && Number.isFinite(Date.parse(metadata.asOf))
    ? new Date(metadata.asOf).toLocaleString("en-US", {
        year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
      }) + " UTC"
    : "As-of unavailable";
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground ${compact ? "text-[10px]" : "text-xs"}`}
      data-status={status} aria-label="Market data provenance">
      <Badge variant={metadata?.mode === "mock" || status === "stale" ? "sideways" : status === "error" || status === "missing" ? "bear" : "subtle"}
        className={compact ? "px-1.5 py-0 text-[9px]" : ""}>
        {metadata?.mode === "mock" ? "SIMULATION" : metadata?.mode?.toUpperCase() ?? "UNVERIFIED"}
      </Badge>
      <span className="break-words">{metadata?.source ?? "Source unavailable"}</span>
      <time dateTime={metadata?.asOf}>{timestamp}</time>
      <span className={status === "stale" || status === "error" || status === "missing" ? "font-medium text-bear" : ""}>
        {status === "loading" ? "Checking freshness…" : status === "stale" ? "STALE · no fresh signal" :
          status === "error" ? error ?? "Invalid data · no fresh signal" : status === "missing" ? "Missing provenance · no fresh signal" : "Within age budget"}
      </span>
      {!compact && metadata && <span>{metadata.isAdjusted ? "Adjusted OHLCV" : "Unadjusted"}</span>}
    </div>
  );
}