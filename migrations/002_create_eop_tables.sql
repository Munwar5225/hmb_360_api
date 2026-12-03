CREATE TABLE IF NOT EXISTS eop_snapshots (
  as_of_date         TEXT PRIMARY KEY,
  is_latest          INTEGER NOT NULL DEFAULT 0 CHECK (is_latest IN (0, 1)),
  column_labels_json TEXT NOT NULL,
  ntb_as_of_label    TEXT NOT NULL,
  casa_summary_date  TEXT NOT NULL,
  seeded_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eop_snapshots_latest
  ON eop_snapshots (is_latest, as_of_date DESC);

CREATE TABLE IF NOT EXISTS eop_branches (
  branch_id      TEXT PRIMARY KEY,
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  portfolio      TEXT NOT NULL CHECK (portfolio IN ('RETAIL', 'SME', 'DIPLOMATIC', 'DIRECT_SALES')),
  stream         TEXT NOT NULL CHECK (stream IN ('CONVENTIONAL', 'ISLAMIC')),
  region         TEXT NOT NULL DEFAULT '',
  rbh_id         TEXT NOT NULL DEFAULT '',
  rbh_name       TEXT NOT NULL DEFAULT '',
  area_id        TEXT NOT NULL DEFAULT '',
  area_name      TEXT NOT NULL DEFAULT '',
  area_head_name TEXT NOT NULL DEFAULT '',
  cluster_id     TEXT NOT NULL DEFAULT '',
  cluster_name   TEXT NOT NULL DEFAULT '',
  sort_order     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_eop_branches_hier
  ON eop_branches (portfolio, stream, rbh_id, area_id, cluster_id);

CREATE INDEX IF NOT EXISTS idx_eop_branches_rbh
  ON eop_branches (rbh_id);

CREATE INDEX IF NOT EXISTS idx_eop_branches_area
  ON eop_branches (area_id);

CREATE INDEX IF NOT EXISTS idx_eop_branches_cluster
  ON eop_branches (cluster_id);

CREATE INDEX IF NOT EXISTS idx_eop_branches_name
  ON eop_branches (portfolio, name);

CREATE TABLE IF NOT EXISTS eop_branch_balances (
  as_of_date   TEXT NOT NULL,
  branch_id    TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('CA', 'SA', 'HCS', 'TD')),
  dec25        REAL NOT NULL DEFAULT 0,
  mar26        REAL NOT NULL DEFAULT 0,
  jun26        REAL NOT NULL DEFAULT 0,
  mstart       REAL NOT NULL DEFAULT 0,
  lwd          REAL NOT NULL DEFAULT 0,
  cur          REAL NOT NULL DEFAULT 0,
  target       REAL NOT NULL DEFAULT 0,
  odc          REAL NOT NULL DEFAULT 0,
  mtd          REAL NOT NULL DEFAULT 0,
  ytd          REAL NOT NULL DEFAULT 0,
  variance     REAL NOT NULL DEFAULT 0,
  sp_dec       REAL NOT NULL DEFAULT 0,
  sp_aug       REAL NOT NULL DEFAULT 0,
  ftm_sep      REAL NOT NULL DEFAULT 0,
  ftm_oct      REAL NOT NULL DEFAULT 0,
  ytd_sep      REAL NOT NULL DEFAULT 0,
  ytd_oct      REAL NOT NULL DEFAULT 0,
  mtd_avg      REAL NOT NULL DEFAULT 0,
  ytd_avg      REAL NOT NULL DEFAULT 0,
  ytd_aug_avg  REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, branch_id, account_type),
  FOREIGN KEY (as_of_date) REFERENCES eop_snapshots (as_of_date) ON DELETE CASCADE,
  FOREIGN KEY (branch_id) REFERENCES eop_branches (branch_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_eop_balances_date_acct
  ON eop_branch_balances (as_of_date, account_type, branch_id);

CREATE INDEX IF NOT EXISTS idx_eop_balances_date_branch
  ON eop_branch_balances (as_of_date, branch_id);

CREATE TABLE IF NOT EXISTS eop_branch_portfolio_extras (
  as_of_date       TEXT NOT NULL,
  branch_id        TEXT NOT NULL,
  ntb_day          INTEGER NOT NULL DEFAULT 0,
  ntb_mtd          INTEGER NOT NULL DEFAULT 0,
  ntb_ytd          INTEGER NOT NULL DEFAULT 0,
  ntb_target_ytd   INTEGER NOT NULL DEFAULT 0,
  ntb_variance_ytd INTEGER NOT NULL DEFAULT 0,
  ca_etb           REAL NOT NULL DEFAULT 0,
  ca_ntb           REAL NOT NULL DEFAULT 0,
  ca_ytd_etb       REAL NOT NULL DEFAULT 0,
  ca_ytd_ntb       REAL NOT NULL DEFAULT 0,
  sa_etb           REAL NOT NULL DEFAULT 0,
  sa_ntb           REAL NOT NULL DEFAULT 0,
  sa_ytd_etb       REAL NOT NULL DEFAULT 0,
  sa_ytd_ntb       REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, branch_id),
  FOREIGN KEY (as_of_date) REFERENCES eop_snapshots (as_of_date) ON DELETE CASCADE,
  FOREIGN KEY (branch_id) REFERENCES eop_branches (branch_id) ON DELETE CASCADE
);
