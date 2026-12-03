# EOP Child Report Mock Files (Option A — Drill-per-Level `POST`)

Synthetic dev data for the four EOP Child Report endpoints. Hierarchy names are
derived from `assets/mock/ntb_report.json` (the dev branch master). **Every
figure is random** — nothing here is a real bank figure.

All 4 endpoints follow the uniform **Option A drill-per-level `POST`** contract
(the same `id_key` + `has_children` pattern used by `POST /eop_report/filter`
and `POST /ntb_report/filter`). Every sum, delta, count, percentage, badge, and
tooltip is calculated on the backend — the mobile app performs zero financial
calculations.

## Sample Response Files vs. Internal Mock-Server Seeds

| Sample Level-1 `POST` Response | Mock-Server Seed (dev/test only) | Endpoint | Summary `child_reports[].id` |
|---|---|---|---|
| `behind_base.json` | `seed_behind_base.json` | `POST /eop_report/child/behind-base` | `behind_base` |
| `movement.json` | `seed_movement.json` | `POST /eop_report/child/movement` | `movement` |
| `week_on_week.json` | `seed_week_on_week.json` | `POST /eop_report/child/week-on-week` | `week_on_week` |
| `flows.json` | `seed_flows.json` | `POST /eop_report/child/flows` | `flows` |

- **`behind_base.json`, `movement.json`, `week_on_week.json`, `flows.json`** are
  exact **Level 1 `POST` API response snapshots** matching the contracts in
  `docs/eop_api/eop_child_*_api.md`.
- **`seed_*.json`** are internal raw seed datasets read exclusively by
  `EopChildMockServer` (`lib/features/eop_report/child/data/mock/eop_child_mock_server.dart`)
  so local dev and tests can drill down every level (`rbh_id` → `area_id` →
  `manager_id`), switch `RETAIL` / `SME`, toggle `ODC` / `MTD` / `YTD`, and
  simulate JWT role scoping dynamically without a live backend.

## Shared `POST` Request Body

```json
{
  "as_of_date": "2026-09-22",
  "segment": "RETAIL",
  "period": "YTD",
  "rbh_id": "Syed Shehryar Ali Zaidi",
  "area_id": "Soorat Khan",
  "manager_id": "B001"
}
```

- Only include keys that apply to the current request (Level 1 omits all `*_id`
  keys).
- `segment` (`"RETAIL"` | `"SME"`) applies to 2-segment reports (`behind-base`,
  `flows`).
- `period` (`"ODC"` | `"MTD"` | `"YTD"`) applies to `flows` Level 2.
- Drilling into a card appends `{ list.id_key: item.id }` to the request body.
