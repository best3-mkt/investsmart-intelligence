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

- InvestSmart UI styles live in `src/investsmart.css` (ported verbatim from the V12 HTML for visual fidelity); extend it there instead of ad-hoc classes.
- Google Ads / Trends access happens only in `src/lib/intelligence.functions.ts` server adapters, disabled by flags until access is approved — never call Google from the browser.

- Public screens use only the Google Trends GitHub Pages feed via `src/lib/trends-feed.ts`; no demo branch or server adapter is imported, so failed reads cannot fall back to simulated metrics.
- Feed reads use no-store and a shared per-read query identifier for both public JSON files; extraction classification comes only from trends.json to avoid stale cache and status metadata confusion.
- Radar term lists are grouped per UF from feed records only (groupByUF over all 27 UFs, empty = no data) inside a fixed-height inner scroll container; why: page height must not grow with the feed.
- Competitor ads come only from the public `competitor-ads.json`/`competitor-ads-status.json` feed via `src/lib/competitor-ads-feed.ts` (same origins, no-store, shared revision, version match); why: read-only, no Meta token in the app, failed reads never become simulated data.
- GA4 (Site & LPs) is the one screen backed by a server read: `src/lib/ga4.functions.ts` → `ga4.server.ts` runs SELECT-only aggregate queries on BigQuery with the `GCP_SERVICE_ACCOUNT_JSON` secret, capped by `maximumBytesBilled`, loaded only when the tab opens; why: credential stays on the server, cost stays bounded, and no per-visitor identifier is ever returned.
- GA4 read failures return a typed status (not_configured / no_tables / error) and never numbers; only `ok` results are cached (15 min, single in-memory entry + Cache-Control). An ambiguous BigQuery 403 ("or perhaps it does not exist") is resolved by a datasets.get/tables.list check with the same token: missing dataset or no `events_*` table = no_tables, anything else stays error.
- GA4 queries run in sequential batches of at most 4 concurrent BigQuery calls (`ga4.server.ts`), and a new query joins or adds a batch without exceeding that; why: the server allows only 6 simultaneous outbound requests and the dataset check may add more.
