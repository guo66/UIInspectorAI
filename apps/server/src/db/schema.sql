-- UI Inspector AI 数据库结构（幂等，可重复执行）

CREATE TABLE IF NOT EXISTS projects (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  base_url      TEXT NOT NULL,
  login_url     TEXT,
  username      TEXT,
  password_enc  TEXT,
  login_type    TEXT NOT NULL DEFAULT 'form',
  login_config  TEXT,
  routes        TEXT NOT NULL,
  active_plan_id TEXT,
  ai_enabled    INTEGER NOT NULL DEFAULT 1,
  interaction_config TEXT,
  api_expectations   TEXT,
  visual_config      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspections (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status        TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'full',
  session_source TEXT,
  plan_id       TEXT,
  plan_version  INTEGER,
  started_at    TEXT,
  finished_at   TEXT,
  total_pages   INTEGER NOT NULL DEFAULT 0,
  passed_pages  INTEGER NOT NULL DEFAULT 0,
  failed_pages  INTEGER NOT NULL DEFAULT 0,
  done_pages    INTEGER NOT NULL DEFAULT 0,
  issue_count   INTEGER NOT NULL DEFAULT 0,
  high_count    INTEGER NOT NULL DEFAULT 0,
  current_page  TEXT,
  error         TEXT,
  ai_enabled    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS page_results (
  id            TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  url           TEXT NOT NULL,
  route_name    TEXT,
  status        TEXT NOT NULL,
  http_status   INTEGER,
  load_ms       INTEGER,
  screenshot    TEXT,
  snapshot      TEXT,
  console_log   TEXT,
  network_log   TEXT,
  dom_summary   TEXT,
  interaction_log TEXT,
  visual_diff     TEXT,
  viewport_width  INTEGER,
  viewport_height INTEGER,
  capture_source  TEXT,
  error         TEXT,
  seq           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS issues (
  id             TEXT PRIMARY KEY,
  inspection_id  TEXT NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  page_result_id TEXT NOT NULL REFERENCES page_results(id) ON DELETE CASCADE,
  project_id     TEXT NOT NULL,
  url            TEXT NOT NULL,
  rule_id        TEXT NOT NULL,
  type           TEXT NOT NULL,
  severity       TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL,
  selector       TEXT,
  element_tag    TEXT,
  element_text   TEXT,
  bbox           TEXT,
  evidence       TEXT,
  ai_status      TEXT NOT NULL DEFAULT 'none',
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS diagnoses (
  id           TEXT PRIMARY KEY,
  issue_id     TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  is_issue     INTEGER NOT NULL,
  severity     TEXT NOT NULL,
  category     TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL,
  root_cause   TEXT,
  suggestion   TEXT,
  confidence   REAL,
  model        TEXT,
  latency_ms   INTEGER,
  raw          TEXT,
  created_at   TEXT NOT NULL
);

-- req#1：视觉基线（每个项目每个页面路径一条，覆盖写复用同一记录）
CREATE TABLE IF NOT EXISTS visual_baselines (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  route_path    TEXT NOT NULL,
  route_name    TEXT,
  screenshot    TEXT NOT NULL,
  width         INTEGER NOT NULL,
  height        INTEGER NOT NULL,
  source        TEXT NOT NULL DEFAULT 'auto',
  inspection_id TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (project_id, route_path)
);

-- 巡检方案：每个项目多版本，projects.active_plan_id 指向当前执行版本
CREATE TABLE IF NOT EXISTS inspection_plans (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision      INTEGER NOT NULL,
  status        TEXT NOT NULL,              -- draft | active | archived
  plan_json     TEXT NOT NULL,
  created_by    TEXT NOT NULL,              -- human | agent
  source        TEXT,                       -- manual | discovery
  created_at    TEXT NOT NULL,
  activated_at  TEXT,
  UNIQUE (project_id, revision)
);

CREATE INDEX IF NOT EXISTS idx_page_results_inspection ON page_results(inspection_id);
CREATE INDEX IF NOT EXISTS idx_issues_inspection ON issues(inspection_id);
CREATE INDEX IF NOT EXISTS idx_issues_project_severity ON issues(project_id, severity);
CREATE INDEX IF NOT EXISTS idx_inspections_project_started ON inspections(project_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_diagnoses_issue ON diagnoses(issue_id);
CREATE INDEX IF NOT EXISTS idx_visual_baselines_project ON visual_baselines(project_id);
CREATE INDEX IF NOT EXISTS idx_inspection_plans_project ON inspection_plans(project_id, revision DESC);
