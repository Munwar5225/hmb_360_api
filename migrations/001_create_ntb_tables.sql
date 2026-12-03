CREATE TABLE IF NOT EXISTS ntb_snapshots (
  as_of_date TEXT PRIMARY KEY,
  is_latest  INTEGER NOT NULL DEFAULT 0 CHECK (is_latest IN (0, 1)),
  seeded_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ntb_snapshots_latest
  ON ntb_snapshots (is_latest, as_of_date DESC);

CREATE TABLE IF NOT EXISTS ntb_service_centers (
  as_of_date      TEXT NOT NULL,
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  segment         TEXT NOT NULL CHECK (segment IN ('Retail', 'SME')),
  stream          TEXT NOT NULL CHECK (stream IN ('Conventional Banking', 'Islamic Banking')),
  region          TEXT NOT NULL DEFAULT '',
  area            TEXT NOT NULL DEFAULT '',
  area_head       TEXT NOT NULL DEFAULT '',
  rbh             TEXT NOT NULL DEFAULT '',
  cluster_manager TEXT NOT NULL DEFAULT '',
  cluster_branch  TEXT NOT NULL DEFAULT '',
  rbh_sme         TEXT NOT NULL DEFAULT '',
  sme_region      TEXT NOT NULL DEFAULT '',
  hub_code        TEXT NOT NULL DEFAULT '',
  hub_name        TEXT NOT NULL DEFAULT '',
  hub_manager     TEXT NOT NULL DEFAULT '',
  sort_order      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, code),
  FOREIGN KEY (as_of_date) REFERENCES ntb_snapshots (as_of_date) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ntb_sc_retail
  ON ntb_service_centers (as_of_date, segment, stream, rbh, area_head, cluster_manager);

CREATE INDEX IF NOT EXISTS idx_ntb_sc_sme
  ON ntb_service_centers (as_of_date, segment, stream, rbh_sme, hub_manager);

CREATE INDEX IF NOT EXISTS idx_ntb_sc_name
  ON ntb_service_centers (as_of_date, name);

CREATE TABLE IF NOT EXISTS ntb_sc_role_metrics (
  as_of_date TEXT NOT NULL,
  sc_code    TEXT NOT NULL,
  role_key   TEXT NOT NULL,
  day        INTEGER NOT NULL DEFAULT 0,
  mtd        INTEGER NOT NULL DEFAULT 0,
  ytd        INTEGER NOT NULL DEFAULT 0,
  fday       INTEGER NOT NULL DEFAULT 0,
  fmtd       INTEGER NOT NULL DEFAULT 0,
  fytd       INTEGER NOT NULL DEFAULT 0,
  tmtd       INTEGER NOT NULL DEFAULT 0,
  tytd       INTEGER NOT NULL DEFAULT 0,
  vmtd       INTEGER NOT NULL DEFAULT 0,
  vytd       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, sc_code, role_key),
  FOREIGN KEY (as_of_date, sc_code)
    REFERENCES ntb_service_centers (as_of_date, code)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ntb_sc_metrics_role
  ON ntb_sc_role_metrics (as_of_date, role_key, sc_code);

CREATE TABLE IF NOT EXISTS ntb_officers (
  as_of_date TEXT NOT NULL,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  rsm        TEXT NOT NULL,
  region     TEXT NOT NULL DEFAULT '',
  day        INTEGER NOT NULL DEFAULT 0,
  mtd        INTEGER NOT NULL DEFAULT 0,
  ytd        INTEGER NOT NULL DEFAULT 0,
  fday       INTEGER NOT NULL DEFAULT 0,
  fmtd       INTEGER NOT NULL DEFAULT 0,
  fytd       INTEGER NOT NULL DEFAULT 0,
  tmtd       INTEGER NOT NULL DEFAULT 0,
  tytd       INTEGER NOT NULL DEFAULT 0,
  vmtd       INTEGER NOT NULL DEFAULT 0,
  vytd       INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (as_of_date, code),
  FOREIGN KEY (as_of_date) REFERENCES ntb_snapshots (as_of_date) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ntb_officers_rsm
  ON ntb_officers (as_of_date, rsm, name);

CREATE TABLE IF NOT EXISTS ntb_role_summaries (
  as_of_date   TEXT NOT NULL,
  portfolio    TEXT NOT NULL CHECK (portfolio IN ('All', 'Retail', 'SME')),
  role         TEXT NOT NULL,
  sort_order   INTEGER NOT NULL,
  head_count   INTEGER,
  zero_balance INTEGER,
  prod_mtd     REAL,
  prod_ytd     REAL,
  PRIMARY KEY (as_of_date, portfolio, role),
  FOREIGN KEY (as_of_date) REFERENCES ntb_snapshots (as_of_date) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ntb_role_summaries_order
  ON ntb_role_summaries (as_of_date, portfolio, sort_order);
