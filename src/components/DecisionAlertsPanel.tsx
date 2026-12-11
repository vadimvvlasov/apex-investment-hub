import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, BellRing, Check, ShieldCheck } from "lucide-react";

import { ManualReviewControl } from "@/components/SignalEvidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DecisionAlert } from "@/services";

interface DecisionAlertsPanelProps {
  alerts: DecisionAlert[];
  onAcknowledgeRegimeChange: () => void;
  isAcknowledging?: boolean;
}

export function DecisionAlertsPanel({
  alerts,
  onAcknowledgeRegimeChange,
  isAcknowledging = false,
}: DecisionAlertsPanelProps) {
  return (
    <section id="decision-alerts" className="ledger-panel p-4" aria-label="Decision Support Alerts">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">Decision Support Alerts</h2>
        </div>
        <Badge variant={alerts.some((alert) => alert.severity === "critical") ? "bear" : alerts.length > 0 ? "sideways" : "bull"}>
          {alerts.length} ACTIVE
        </Badge>
      </div>

      {alerts.length === 0 ? (
        <div className="flex items-center gap-2 rounded-md bg-bull-subtle p-3 text-sm text-foreground" role="status">
          <ShieldCheck className="h-4 w-4 shrink-0 text-bull" />
          <span>No active alerts. Trading-rule verdicts remain UNKNOWN.</span>
        </div>
      ) : (
        <div className="space-y-2" role="alert">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className={`flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between ${
                alert.severity === "critical"
                  ? "border-bear/35 bg-bear-subtle"
                  : "border-sideways/35 bg-sideways-subtle"
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${alert.severity === "critical" ? "text-bear" : "text-sideways"}`}
                />
                <div>
                  <p className="text-sm font-semibold text-foreground">{alert.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {alert.description}
                  </p>
                  {alert.type === "trailing-stop-unknown" && alert.symbol && (
                    <div className="mt-2"><ManualReviewControl symbol={alert.symbol} signal="trailing-stop" label="Trailing stop" /></div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 pl-6 sm:pl-0">
                {alert.acknowledgeable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isAcknowledging}
                    onClick={onAcknowledgeRegimeChange}
                  >
                    <Check className="h-3.5 w-3.5" /> Acknowledge
                  </Button>
                )}
                <Link to={alert.actionHref}>
                  <Button type="button" size="sm" variant="ghost">
                    {alert.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
