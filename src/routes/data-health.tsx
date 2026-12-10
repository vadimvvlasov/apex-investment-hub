import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";

import { ProviderErrorState } from "@/components/SignalEvidence";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTimestamp } from "@/lib/format";
import { dataHealthQueryOptions } from "@/services";

export const Route = createFileRoute("/data-health")({
  head: () => ({
    meta: [
      { title: "Data Health — ApexLedger" },
      { name: "description", content: "Per-symbol market data source, as-of date, last bar and missing or stale bar counts." },
      { property: "og:title", content: "Data Health — ApexLedger" },
      { property: "og:description", content: "Check provenance and completeness of every symbol's price history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dataHealthQueryOptions()),
  errorComponent: ({ error }) => (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <ProviderErrorState title="Data Health unavailable" reason={error instanceof Error ? error.message : "Provider call failed"} />
    </main>
  ),
  component: DataHealthPage,
});

function DataHealthPage() {
  const { data: rows } = useSuspenseQuery(dataHealthQueryOptions());
  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Data Health</h1>
        <p className="text-sm text-muted-foreground">Daily history per symbol. Missing/stale counts use weekdays only (no holiday calendar).</p>
      </div>
      {rows.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">No symbols reported by the data provider.</p>
      ) : (
        <div className="ledger-panel overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead><TableHead>Source</TableHead><TableHead>As of</TableHead>
                <TableHead>Last bar</TableHead><TableHead className="text-right">Missing bars</TableHead>
                <TableHead className="text-right">Stale bars</TableHead><TableHead>Simulation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.symbol}>
                  <TableCell className="num font-semibold">{r.symbol}</TableCell>
                  <TableCell className="text-xs">{r.source}{r.error && <span className="block text-bear">Error: {r.error}</span>}</TableCell>
                  <TableCell className="num text-xs">{r.asOf ? formatTimestamp(r.asOf) : "—"}</TableCell>
                  <TableCell className="num text-xs">{r.lastBarDate ?? "—"}</TableCell>
                  <TableCell className="num text-right">{r.missingBars}</TableCell>
                  <TableCell className="num text-right">{r.staleBars}</TableCell>
                  <TableCell>{r.simulated ? <Badge variant="sideways">SIMULATION</Badge> : <Badge variant="outline">{r.mode.toUpperCase()}</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </main>
  );
}
