-- Clicks turned out to be 97% of all events, some 130 thousand a day, and every panel was reading
-- all of them to count visitors. These two tables answer the panels instead.

-- One row per session, project and hour, kept up to date as the events arrive.
CREATE TABLE visits (
  ts         INTEGER NOT NULL,                 -- start of the hour, ms since epoch
  project    TEXT NOT NULL,
  session_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  country    TEXT,
  device     TEXT,
  browser    TEXT,
  os         TEXT,
  referrer   TEXT,                             -- host of the outside site it came from
  pageviews  INTEGER NOT NULL DEFAULT 0,
  clicks     INTEGER NOT NULL DEFAULT 0,
  errors     INTEGER NOT NULL DEFAULT 0,
  day        TEXT GENERATED ALWAYS AS (strftime('%Y-%m-%d', ts / 1000 - 10800, 'unixepoch')) VIRTUAL,
  PRIMARY KEY (ts, project, session_id)
) WITHOUT ROWID;

-- The most viewed pages and most pressed buttons of each whole day, added every night. This is
-- what is left of the clicks once they are deleted.
CREATE TABLE top_days (
  name     TEXT NOT NULL,                      -- click or pageview
  ts       INTEGER NOT NULL,                   -- midnight in Brasília, ms since epoch
  project  TEXT NOT NULL,
  label    TEXT NOT NULL,                      -- the button's text, or the path
  total    INTEGER NOT NULL,
  visitors INTEGER NOT NULL,                   -- of that day
  PRIMARY KEY (name, ts, project, label)
) WITHOUT ROWID;

-- The panels' project filter is optional, so an index that starts with the project never served
-- them. One that starts with the name lets a question about errors skip all the clicks.
CREATE INDEX events_name_ts ON events (name, ts);
DROP INDEX events_project_name_ts;
