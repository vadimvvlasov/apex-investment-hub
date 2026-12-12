<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project Architecture Rules

- **Centralized Services Layer.** All data reads and mutations must go through `src/services/` (`getApexLedgerService()` implementing `ApexLedgerService`) so the mock implementation can be swapped cleanly for an HTTP/Python backend without editing UI components.
- **Raw history and derived indicators.** Keep raw OHLCV separate from SMA fields; calculate complete-window averages and calendar aggregates in framework-free `src/domain/` modules so persisted and HTTP data share the same calculation rules.
- **Market provenance boundaries.** Expose quote/OHLCV providers through `ApexLedgerService.marketData`, validate provenance in the adapters, and keep scan execution timestamps separate from market as-of timestamps so analysis cannot manufacture fresh prices.
- **Chart theme.** Resolve semantic CSS tokens inside the browser chart effect instead of hardcoded chart colors so the chart follows the app theme.

- **Domain boundary.** All indicator, regime, ranking, alert and sizing calculations live in `src/domain/` with no React imports; UI only renders measured results and undecided verdicts, so providers share identical calculations.
- **Manual review history.** All manual reviews go through `ApexLedgerService` and the independent local review store; append-only records with reason, reviewer and timestamp must never overwrite computed market data.
