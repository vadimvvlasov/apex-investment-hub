import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatTimestamp } from "@/lib/format";
import {
  apexQueryKeys,
  getApexLedgerService,
  manualReviewsQueryOptions,
  reviewHistory,
  type ManualReviewStatus,
  type SignalKey,
  type SignalVerdict,
} from "@/services";

export function VerdictBadge({ verdict }: { verdict: SignalVerdict }) {
  return <Badge variant="outline" className="num text-[10px]">{verdict.label}</Badge>;
}

const STATUS_LABEL: Record<ManualReviewStatus, string> = { pass: "Pass", fail: "Fail", unknown: "Unknown" };

export function ManualReviewControl({ symbol, signal, label }: { symbol: string; signal: SignalKey; label: string }) {
  const queryClient = useQueryClient();
  const { data: all = [] } = useQuery(manualReviewsQueryOptions(symbol));
  const history = reviewHistory(all, symbol, signal);
  const latest = history[0];
  const [status, setStatus] = useState<ManualReviewStatus>("unknown");
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () => getApexLedgerService().appendManualReview({ symbol, signal, status, reason }),
    onSuccess: () => {
      setReason("");
      void queryClient.invalidateQueries({ queryKey: apexQueryKeys.manualReviews(symbol) });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save review"),
  });

  return (
    <div className="space-y-2 rounded-md border border-dashed border-border p-2.5" data-testid={`manual-review-${signal}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-foreground">Manual review · {label}</p>
        <span className="text-[11px] text-muted-foreground">
          {latest ? `${STATUS_LABEL[latest.status]} · ${latest.reviewer} · ${formatTimestamp(latest.createdAt)}` : "Not reviewed"}
        </span>
      </div>
      <div role="radiogroup" aria-label={`${label} manual status`} className="flex gap-1">
        {(["pass", "fail", "unknown"] as const).map((s) => (
          <Button key={s} type="button" size="sm" role="radio" aria-checked={status === s}
            variant={status === s ? "default" : "outline"} className="h-7 px-2.5 text-xs" onClick={() => setStatus(s)}>
            {STATUS_LABEL[s]}
          </Button>
        ))}
      </div>
      <Textarea aria-label={`${label} review reason`} placeholder="Reason (required)" value={reason}
        onChange={(e) => setReason(e.target.value)} className="min-h-14 text-xs" />
      <Button type="button" size="sm" variant="outline" disabled={!reason.trim() || save.isPending} onClick={() => save.mutate()}>
        Record review
      </Button>
      {history.length > 0 && (
        <ol aria-label={`${label} review history`} className="space-y-1 border-t border-border pt-2">
          {history.map((e) => (
            <li key={e.id} className="text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">{STATUS_LABEL[e.status]}</span> · {e.reviewer} · {formatTimestamp(e.createdAt)} — {e.reason}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function ProviderErrorState({ title = "Market data unavailable", source, asOf, reason }: { title?: string; source?: string | undefined; asOf?: string | null | undefined; reason: string }) {
  return (
    <div role="alert" className="rounded-md border border-bear/35 bg-bear-subtle p-4 text-sm">
      <p className="font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">Source: {source ?? "unknown"} · As of: {asOf ? formatTimestamp(asOf) : "unknown"}</p>
      <p className="mt-1 text-xs text-foreground">Reason: {reason}</p>
      <p className="mt-1 text-xs text-muted-foreground">No simulated data is substituted.</p>
    </div>
  );
}
