import type { Env } from "./env";

export const DAY = 86_400_000;
/** Midnight in Brasília is 03:00 UTC. */
const MIDNIGHT = 3 * 3_600_000;
const dayOf = (ts: number) => Math.floor((ts - MIDNIGHT) / DAY) * DAY + MIDNIGHT;

/**
 * One day of `events` into `top_days`: the 300 most viewed pages and the 300 most pressed buttons
 * of each project. The long tail is left out, which is what bounds the table.
 */
export const ROLL_UP_DAY = `
INSERT OR REPLACE INTO top_days (name, ts, project, label, total, visitors)
SELECT name, ?1, project, label, total, visitors FROM (
  SELECT name, project, label, SUM(n) AS total, COUNT(DISTINCT visitor_id) AS visitors,
         ROW_NUMBER() OVER (PARTITION BY name, project ORDER BY SUM(n) DESC, label) AS place
  FROM (
    SELECT name, project, visitor_id,
           CASE name WHEN 'click' THEN props->>'text' ELSE path END AS label,
           COALESCE(props->>'n', 1) AS n
    FROM events
    WHERE name IN ('click', 'pageview') AND ts >= ?1 AND ts < ?1 + ${DAY}
  )
  WHERE label <> ''
  GROUP BY 1, 2, 3
)
WHERE place <= 300`;

/** Adds every whole day that is still missing, so a night the cron failed is made up by the next. */
export async function rollUp(env: Env, now = Date.now()): Promise<number> {
  const at = await env.DB.prepare(
    "SELECT (SELECT MAX(ts) FROM top_days WHERE name = 'pageview') AS last, (SELECT MIN(ts) FROM events) AS first",
  ).first<{ last: number | null; first: number | null }>();
  if (at?.first == null) return 0;
  let days = 0;
  for (let day = at.last === null ? dayOf(at.first) : at.last + DAY; day < dayOf(now); day += DAY) {
    await env.DB.prepare(ROLL_UP_DAY).bind(day).run();
    days++;
  }
  return days;
}
