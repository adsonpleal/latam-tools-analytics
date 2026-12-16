-- One row per thing somebody did on one of the sites.
--
-- `day` and `hour` are generated in Brasília time (UTC-3, no daylight saving since 2019), so a
-- dashboard groups by the day the visitor lived and nobody has to remember the offset.
CREATE TABLE events (
  id         TEXT PRIMARY KEY,                 -- minted in the browser; a retried batch dedupes on it
  ts         INTEGER NOT NULL,                 -- ms since epoch, corrected to the server's clock
  project    TEXT NOT NULL,                    -- from the Origin header, never from the payload
  name       TEXT NOT NULL,                    -- pageview, click, change, error, or a custom event
  visitor_id TEXT NOT NULL,                    -- the lt_id cookie, shared by every *.latam-tools.com.br
  session_id TEXT NOT NULL,                    -- 30 minutes idle ends it; also shared between sites
  path       TEXT NOT NULL DEFAULT '',         -- long segments (share tokens) collapsed to :token
  url        TEXT,                             -- the full address, pageviews only
  referrer   TEXT,                             -- pageviews only
  country    TEXT,
  device     TEXT,                             -- desktop | mobile | tablet
  browser    TEXT,
  os         TEXT,
  props      TEXT NOT NULL DEFAULT '{}',       -- JSON object
  day        TEXT GENERATED ALWAYS AS (strftime('%Y-%m-%d', ts / 1000 - 10800, 'unixepoch')) VIRTUAL,
  hour       TEXT GENERATED ALWAYS AS (strftime('%Y-%m-%d %H:00', ts / 1000 - 10800, 'unixepoch')) VIRTUAL
);

-- Every index is one more row written per event, so there are only the three access paths
-- that exist: a time window, one event of one project, and one visitor's timeline.
CREATE INDEX events_ts ON events (ts);
CREATE INDEX events_project_name_ts ON events (project, name, ts);
CREATE INDEX events_visitor_ts ON events (visitor_id, ts);

-- First and last sight of each visitor. Telling new from returning out of `events` alone would
-- scan all of history on every load, and would be wrong once retention starts deleting it.
CREATE TABLE visitors (
  id            TEXT PRIMARY KEY,
  first_seen    INTEGER NOT NULL,
  last_seen     INTEGER NOT NULL,
  first_project TEXT NOT NULL,
  first_day     TEXT GENERATED ALWAYS AS (strftime('%Y-%m-%d', first_seen / 1000 - 10800, 'unixepoch')) VIRTUAL
);
CREATE INDEX visitors_first_seen ON visitors (first_seen);
CREATE INDEX visitors_last_seen ON visitors (last_seen);

-- A dashboard is one document, panels included, so an agent reads it, edits it and puts it back.
-- `version` refuses the write of whoever read an older copy.
CREATE TABLE dashboards (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position    INTEGER NOT NULL DEFAULT 100,
  panels      TEXT NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL
);
