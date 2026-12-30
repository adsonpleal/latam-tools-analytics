import {
  CONSENT_COOKIE,
  COOKIE_MAX_AGE,
  MAX_BODY,
  MAX_EVENTS,
  MAX_PROPS,
  UUID,
  VISITOR_COOKIE,
  type WireBatch,
} from "../shared/protocol";
import { projectOf, ROOT_DOMAIN } from "../shared/sites";
import type { Env } from "./env";
import { collapsePath, parseUserAgent } from "./normalize";

const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** CORS headers for one of our sites, or null for anybody else. Shared by both public routes. */
function welcome(request: Request, env: Env) {
  const origin = request.headers.get("Origin");
  const project = projectOf(origin, env.ALLOW_LOCALHOST === "1");
  if (!project || !origin) return null;
  const headers = new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin",
  });
  const reply = (status: number, body: string | null = null) => new Response(body, { status, headers });
  return { project, headers, reply };
}

/**
 * Remembers the answer to the cookie question. No id comes in and nothing is stored: the only
 * reason for a round trip is that Safari erases a cookie written by JavaScript after seven days,
 * and would have us ask the person who said no again every week.
 */
export async function consent(request: Request, env: Env): Promise<Response> {
  const site = welcome(request, env);
  if (!site) return new Response("unknown origin", { status: 403 });
  if (request.method !== "POST") return site.reply(405);
  const answer = (await request.text()).slice(0, 8);
  if (answer !== "yes" && answer !== "no") return site.reply(400);
  site.headers.append("Set-Cookie", cookie(CONSENT_COOKIE, answer, site.project === "dev"));
  return site.reply(204);
}

/**
 * Where events arrive. There is no key, because a key shipped inside a public page is public.
 * What stands here instead:
 *
 *  - `Origin` has to be one of our sites. A browser sets that header itself and no page can forge
 *    it, so another website cannot send events through its visitors. A script outside a browser
 *    can write any header it likes, so this is a filter and NOT authentication.
 *  - A rate limit per IP, strict validation and size ceilings, which bound what such a script
 *    could pollute.
 *
 * The consequence for everything downstream: an event is a claim, never a proof, and the text in
 * it was possibly written by a stranger for an agent to read.
 */
export async function ingest(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const site = welcome(request, env);
  if (!site) return new Response("unknown origin", { status: 403 });
  const { project, headers, reply } = site;

  // lt.js posts text/plain and never triggers a preflight; this answers whoever does.
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "POST");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    return reply(204);
  }
  if (request.method !== "POST") return reply(405);

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await env.INGEST_LIMIT.limit({ key: ip })).success) return reply(429);

  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY) return reply(413);
  const text = await request.text();
  if (text.length > MAX_BODY) return reply(413);
  const batch = parseBatch(text);
  if (!batch) return reply(400, "malformed batch");

  const ua = parseUserAgent(request.headers.get("User-Agent") ?? "");
  // Crawlers run JavaScript too. They are not visitors, and get no cookie either.
  if (ua.bot) return reply(204);

  const country = (request.cf?.country as string | undefined) ?? null;
  const rows = [];
  for (const e of batch.e) {
    if (!e || typeof e !== "object" || !UUID.test(String(e.i)) || !NAME.test(String(e.n))) continue;
    if (typeof e.t !== "number" || !Number.isFinite(e.t)) continue;
    // The browser's clock can be off by years, but the DISTANCE between two of its readings is
    // right, so each event is placed relative to the moment the batch was sent.
    const age = Math.min(Math.max(batch.now - e.t, 0), DAY);
    const ts = Math.round(now - age);
    const pageview = e.n === "pageview";
    const clicks = e.n === "click" ? pressesOf(e.d) : 0;
    const referrer = pageview ? str(e.r, 512) : null;
    rows.push({
      id: e.i,
      ts,
      hour: ts - (ts % HOUR),
      clicks,
      host: outsideHost(referrer),
      name: e.n,
      path: collapsePath(str(e.p, 2048) ?? ""),
      url: pageview ? str(e.u, 2048) : null,
      referrer,
      props: propsOf(e.d, clicks),
    });
  }

  if (rows.length > 0) {
    const times = rows.map((r) => r.ts);
    // One bound parameter carrying the whole batch: D1 allows 100 per statement, and a row per
    // placeholder would hit that at seven events.
    await env.DB.batch([
      // Before the events themselves, which is how it can tell a retried one from a new one.
      env.DB.prepare(
        `INSERT INTO visits
           (ts, project, session_id, visitor_id, country, device, browser, os, referrer, pageviews, clicks, errors)
         SELECT value->>'hour', ?2, ?4, ?3, ?5, ?6, ?7, ?8, MAX(value->>'host'),
                SUM(value->>'name' = 'pageview'), SUM(value->>'clicks'), SUM(value->>'name' = 'error')
         FROM json_each(?1)
         WHERE NOT EXISTS (SELECT 1 FROM events WHERE id = value->>'id')
         GROUP BY value->>'hour'
         ON CONFLICT DO UPDATE SET
           referrer = COALESCE(referrer, excluded.referrer),
           pageviews = pageviews + excluded.pageviews,
           clicks = clicks + excluded.clicks,
           errors = errors + excluded.errors`,
      ).bind(JSON.stringify(rows), project, batch.v, batch.s, country, ua.device, ua.browser, ua.os),
      env.DB.prepare(
        `INSERT OR IGNORE INTO events
           (id, ts, project, name, visitor_id, session_id, path, url, referrer, country, device, browser, os, props)
         SELECT value->>'id', value->>'ts', ?2, value->>'name', ?3, ?4, value->>'path', value->>'url',
                value->>'referrer', ?5, ?6, ?7, ?8, value->>'props'
         FROM json_each(?1)`,
      ).bind(JSON.stringify(rows), project, batch.v, batch.s, country, ua.device, ua.browser, ua.os),
      env.DB.prepare(
        `INSERT INTO visitors (id, first_seen, last_seen, first_project) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (id) DO UPDATE SET last_seen = MAX(last_seen, excluded.last_seen)`,
      ).bind(batch.v, Math.min(...times), Math.max(...times), project),
    ]);
  }

  // Set here and not only by the script: Safari erases a cookie written by JavaScript after
  // seven days, and leaves alone one that came in a first-party response.
  headers.append("Set-Cookie", cookie(VISITOR_COOKIE, batch.v, project === "dev"));
  return reply(204);
}

function cookie(name: string, value: string, local: boolean): string {
  const scope = local ? "" : `; Domain=${ROOT_DOMAIN}; Secure`;
  return `${name}=${value}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${scope}`;
}

function parseBatch(text: string): WireBatch | null {
  let b: WireBatch;
  try {
    b = JSON.parse(text) as WireBatch;
  } catch {
    return null;
  }
  if (!b || typeof b !== "object" || !UUID.test(String(b.v)) || !UUID.test(String(b.s))) return null;
  if (typeof b.now !== "number" || !Number.isFinite(b.now)) return null;
  if (!Array.isArray(b.e) || b.e.length > MAX_EVENTS) return null;
  return b;
}

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value ? value.slice(0, max) : null;
}

/** How many times it was pressed in a row. Bounded, because anybody can write any number here. */
function pressesOf(props: Record<string, unknown> | undefined): number {
  const n = props?.["n"];
  return typeof n === "number" && Number.isInteger(n) && n > 1 ? Math.min(n, 1000) : 1;
}

/** The site somebody came from, unless it is one of ours. */
function outsideHost(referrer: string | null): string | null {
  const host = referrer?.split("//")[1]?.split("/")[0]?.toLowerCase();
  return host && host !== ROOT_DOMAIN && !host.endsWith(`.${ROOT_DOMAIN}`) ? host : null;
}

function propsOf(value: unknown, clicks: number): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "{}";
  const json = JSON.stringify(clicks ? { ...value, n: clicks > 1 ? clicks : undefined } : value);
  return json.length <= MAX_PROPS ? json : '{"truncated":true}';
}
