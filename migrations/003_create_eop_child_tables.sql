CREATE TABLE IF NOT EXISTS seed_metadata (
  seed_key    TEXT PRIMARY KEY,
  source_hash TEXT NOT NULL,
  row_counts  TEXT NOT NULL,
  seeded_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eop_child_metadata (
  report_type  TEXT NOT NULL CHECK (report_type IN ('movement', 'flows', 'week_on_week', 'behind_base')),
  as_of_date   TEXT NOT NULL,
  is_latest    INTEGER NOT NULL DEFAULT 0 CHECK (is_latest IN (0, 1)),
  title        TEXT NOT NULL,
  unit         TEXT NOT NULL,
  display_date TEXT NOT NULL DEFAULT '',
  meta_json    TEXT NOT NULL,
  PRIMARY KEY (report_type, as_of_date)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_meta_latest
  ON eop_child_metadata (report_type, is_latest, as_of_date DESC);

CREATE TABLE IF NOT EXISTS eop_child_movement_clusters (
  as_of_date      TEXT NOT NULL,
  cluster_key     TEXT NOT NULL,
  cluster_branch  TEXT NOT NULL,
  cluster_manager TEXT NOT NULL,
  area            TEXT NOT NULL DEFAULT '',
  area_head       TEXT NOT NULL,
  rbh             TEXT NOT NULL,
  sp_avg          REAL,
  ftm_prev        REAL,
  ftm_cur         REAL,
  ytd_avg         REAL,
  change_val      REAL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, cluster_key)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_mv_cl_hier
  ON eop_child_movement_clusters (as_of_date, rbh, area_head, sort_order);

CREATE TABLE IF NOT EXISTS eop_child_movement_branches (
  as_of_date      TEXT NOT NULL,
  branch_key      TEXT NOT NULL,
  name            TEXT NOT NULL,
  cluster_key     TEXT NOT NULL,
  cluster_manager TEXT NOT NULL,
  area            TEXT NOT NULL DEFAULT '',
  area_head       TEXT NOT NULL,
  rbh             TEXT NOT NULL,
  stream          TEXT NOT NULL DEFAULT '',
  sp_avg          REAL,
  ftm_prev        REAL,
  ftm_cur         REAL,
  ytd_avg         REAL,
  change_val      REAL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, branch_key)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_mv_br_hier
  ON eop_child_movement_branches (as_of_date, rbh, area_head, cluster_key, sort_order);

CREATE TABLE IF NOT EXISTS eop_child_wow_branches (
  as_of_date            TEXT NOT NULL,
  branch_key            TEXT NOT NULL,
  name                  TEXT NOT NULL,
  rbh                   TEXT NOT NULL,
  area_head             TEXT NOT NULL,
  area                  TEXT NOT NULL DEFAULT '',
  cluster_manager       TEXT NOT NULL,
  cluster_branch        TEXT NOT NULL,
  cluster_composite_key TEXT NOT NULL,
  stream                TEXT NOT NULL DEFAULT '',
  sp                    REAL,
  today                 REAL,
  wtd                   REAL,
  week_comm             REAL,
  comm_var              REAL,
  sort_order            INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, branch_key)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_wow_hier
  ON eop_child_wow_branches (as_of_date, rbh, area_head, cluster_composite_key, sort_order);

CREATE TABLE IF NOT EXISTS eop_child_behind_base_managers (
  as_of_date  TEXT NOT NULL,
  segment     TEXT NOT NULL CHECK (segment IN ('RETAIL', 'SME')),
  entry_type  TEXT NOT NULL CHECK (entry_type IN ('MANAGER', 'MANAGER_SELF')),
  manager_key TEXT NOT NULL,
  head        TEXT NOT NULL,
  base_val    REAL,
  current_val REAL,
  ytd_val     REAL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, segment, entry_type, manager_key)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_bb_mgr_scope
  ON eop_child_behind_base_managers (as_of_date, segment, entry_type, head, sort_order);

CREATE TABLE IF NOT EXISTS eop_child_behind_base_sc (
  as_of_date     TEXT NOT NULL,
  segment        TEXT NOT NULL CHECK (segment IN ('RETAIL', 'SME')),
  sc_key         TEXT NOT NULL,
  name           TEXT NOT NULL,
  head           TEXT NOT NULL,
  area           TEXT NOT NULL DEFAULT '',
  area_head      TEXT NOT NULL DEFAULT '',
  manager_key    TEXT NOT NULL,
  manager_branch TEXT NOT NULL DEFAULT '',
  manager_name   TEXT NOT NULL DEFAULT '',
  stream         TEXT NOT NULL DEFAULT '',
  base_val       REAL,
  current_val    REAL,
  ytd_val        REAL,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, segment, sc_key)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_bb_sc_hier
  ON eop_child_behind_base_sc (as_of_date, segment, head, area_head, manager_key, sort_order);

CREATE TABLE IF NOT EXISTS eop_child_flows_branches (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  as_of_date      TEXT NOT NULL,
  segment         TEXT NOT NULL CHECK (segment IN ('RETAIL', 'SME')),
  head            TEXT NOT NULL,
  period          TEXT NOT NULL CHECK (period IN ('ODC', 'MTD', 'YTD')),
  flow            TEXT NOT NULL CHECK (flow IN ('INFLOW', 'OUTFLOW')),
  rank_order      INTEGER NOT NULL,
  branch_name     TEXT NOT NULL,
  amount          REAL NOT NULL,
  region          TEXT NOT NULL DEFAULT '',
  area            TEXT NOT NULL DEFAULT '',
  area_head       TEXT NOT NULL DEFAULT '',
  cluster_branch  TEXT NOT NULL DEFAULT '',
  cluster_manager TEXT NOT NULL DEFAULT '',
  rbh             TEXT NOT NULL DEFAULT '',
  hub_name        TEXT NOT NULL DEFAULT '',
  hub_manager     TEXT NOT NULL DEFAULT '',
  rbh_sme         TEXT NOT NULL DEFAULT '',
  stream          TEXT NOT NULL DEFAULT '',
  UNIQUE (as_of_date, segment, head, period, flow, rank_order)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_flows_br_lookup
  ON eop_child_flows_branches (as_of_date, segment, head, period, flow, rank_order);

CREATE TABLE IF NOT EXISTS eop_child_flows_branch_customers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_branch_id INTEGER NOT NULL,
  customer_rank  INTEGER NOT NULL,
  customer_name  TEXT NOT NULL,
  amount         REAL NOT NULL,
  UNIQUE (flow_branch_id, customer_rank),
  FOREIGN KEY (flow_branch_id) REFERENCES eop_child_flows_branches (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_eop_child_flows_cust_parent
  ON eop_child_flows_branch_customers (flow_branch_id, customer_rank);

CREATE TABLE IF NOT EXISTS eop_child_flows_clients (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  as_of_date      TEXT NOT NULL,
  segment         TEXT NOT NULL CHECK (segment IN ('RETAIL', 'SME')),
  head            TEXT NOT NULL,
  period          TEXT NOT NULL CHECK (period IN ('ODC', 'MTD', 'YTD')),
  flow            TEXT NOT NULL CHECK (flow IN ('INFLOW', 'OUTFLOW')),
  rank_order      INTEGER NOT NULL,
  client_name     TEXT NOT NULL,
  amount          REAL NOT NULL,
  branch_name     TEXT NOT NULL DEFAULT '',
  region          TEXT NOT NULL DEFAULT '',
  area            TEXT NOT NULL DEFAULT '',
  area_head       TEXT NOT NULL DEFAULT '',
  cluster_branch  TEXT NOT NULL DEFAULT '',
  cluster_manager TEXT NOT NULL DEFAULT '',
  rbh             TEXT NOT NULL DEFAULT '',
  hub_name        TEXT NOT NULL DEFAULT '',
  hub_manager     TEXT NOT NULL DEFAULT '',
  rbh_sme         TEXT NOT NULL DEFAULT '',
  stream          TEXT NOT NULL DEFAULT '',
  UNIQUE (as_of_date, segment, head, period, flow, rank_order)
);

CREATE INDEX IF NOT EXISTS idx_eop_child_flows_cl_lookup
  ON eop_child_flows_clients (as_of_date, segment, head, period, flow, rank_order);
