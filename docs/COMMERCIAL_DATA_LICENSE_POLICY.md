# SKORZE AI — Commercial Data & Licensing Policy

Last reviewed: 2026-12-04

This document is an engineering checklist, not legal advice. Re-check provider terms before each public/commercial release.

## Product rule

SKORZE AI may earn revenue through subscriptions, advertising or paid analysis only when every dataset used to deliver that feature has documented rights for the intended commercial use. "Free to access" does not mean "free for commercial reuse".

## Source register

| Source | Intended use | Commercial status | Required action |
|---|---|---|---|
| OpenFootball (football.json) | Historical fixtures/results and model backtests | CC0-1.0 public-domain dedication | Keep source provenance; suitable as the preferred historical results base. |
| OpenLigaDB | Fixtures/results where available | ODbL 1.0 explicitly permits commercial use | Display attribution: "Data from OpenLigaDB (www.openligadb.de), licensed under ODbL 1.0". If redistributing a modified database, comply with ODbL share-alike and no-technical-restrictions requirements. API fair-use terms still apply; central caching and low polling frequency required. |
| Open-Matchday | Existing supplementary 2026/27 fixtures, statistics and goal events | Repository/project terms describe informational, non-commercial use | NOT approved for revenue-generating production. Keep existing rows identifiable by source; do not use this source in paid features or commercial model training/inference unless written permission or a commercial licence is obtained. Replace or quarantine these rows for commercial release. |
| StatsBomb Open Data | Potential historical event-level / shot-quality research | Research and genuine-interest terms; commercial exploitation is not approved by the published terms | Do not include in commercial product, paid model training or paid analysis without written commercial permission. |
| OpenPlay | Candidate historical event/xG dataset | Licence not yet verified from authoritative provider terms | BLOCKED pending inspection of the exact repository licence and upstream data rights. Do not ingest into production before clearance. |
| Fantasy Premier League public API | Premier League availability context | Public endpoint; no commercial reuse grant verified here | Treat as non-cleared for commercial use until written terms/API permission are confirmed. |
| OpenFoot Starter | Fixtures/results/table/live data under account plan | Access is subject to the provider's current plan and terms; free-plan availability alone is not proof of commercial redistribution rights | Obtain written confirmation that the selected plan permits commercial app display, caching, derived analytics and expected traffic before monetization. |

## Required engineering controls before monetization

1. Every imported row must retain source name, source record ID, retrieval timestamp and applicable licence/permission status.
2. Paid features must not consume rows from sources marked non-commercial, unknown or pending permission.
3. Keep raw source datasets separate from SKORZE AI's own derived model outputs.
4. Do not redistribute third-party club crests, player photos or competition logos merely because an API returns image URLs. Obtain separate image rights or use original/licensed artwork.
5. Cache centrally, respect rate limits, back off on 429/5xx, and avoid one upstream request per app user.
6. Publish a user-visible data-source/attribution page.
7. Before monetization, run a source audit, remove or quarantine uncleared data from paid pipelines, and obtain legal review of the intended product and provider agreements.

## Safe initial commercial direction

- Use OpenFootball CC0 results for historical baseline and backtesting.
- Use OpenLigaDB results commercially only with ODbL attribution and compliance with API fair-use terms.
- Treat OpenFoot as conditional until written commercial scope is confirmed.
- Build SKORZE AI's own statistical models from cleared inputs; keep backtests chronological and prevent look-ahead leakage.
- Do not market provider xG, player availability or event-level tactical coverage where the source does not actually supply it.

## Public attribution copy

- OpenLigaDB: "Data from OpenLigaDB (www.openligadb.de), licensed under ODbL 1.0."
- OpenFootball: "Historical results data: OpenFootball (football.json), CC0 1.0."

