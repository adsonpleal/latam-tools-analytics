import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { expire } from "../../src/worker/index";
import { ingest } from "../../src/worker/ingest";
import { rollUp } from "../../src/worker/rollup";

const SITE = "https://simulador.latam-tools.com.br";
const API = "https://analytics.latam-tools.com.br";
const V = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const SELF = { fetch: (url: string, init?: RequestInit) => exports.default.fetch(new Request(url, init)) };

let ip = 0;
beforeEach(async () => {
  ip++; // a fresh rate-limit bucket per test
  await env.DB.batch(["events", "visitors", "visits", "top_days"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

const event = (over: object = {}) => ({ i: crypto.randomUUID(), n: "click", t: Date.now(), p: "/", ...over });

function send(events: unknown[], { origin = SITE as string | null, ua = CHROME, body = {} as object, now = Date.now() } = {}) {
  const headers: Record<string, string> = { "User-Agent": ua, "CF-Connecting-IP": `10.0.0.${ip}` };
  if (origin) headers["Origin"] = origin;
  return SELF.fetch(`${API}/api/ingest`, {
    method: "POST",
    headers,
    body: JSON.stringify({ v: V, s: S, now, e: events, ...body }),
  });
}

const call = (method: string, path: string, body?: unknown, token = env.AGENT_TOKEN) =>
  SELF.fetch(API + path, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const rows = async () => (await env.DB.prepare("SELECT * FROM events ORDER BY ts").all()).results;

describe("ingest", () => {
  it("stores an event under the project its Origin belongs to, and sets the shared cookie", async () => {
    const r = await send([event({ d: { text: "Reportar", project: "recap" } })]);
    expect(r.status).toBe(204);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(r.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    const cookie = r.headers.get("Set-Cookie")!;
    expect(cookie).toContain(`lt_id=${V}`);
    expect(cookie).toContain("Domain=latam-tools.com.br");
    expect(cookie).toContain("Secure");
    expect(await rows()).toMatchObject([
      { project: "simulador", name: "click", visitor_id: V, session_id: S, browser: "Chrome", os: "Windows", device: "desktop" },
    ]);
  });

  it.each([
    null,
    "null",
    "https://example.com",
    "http://simulador.latam-tools.com.br",
    "https://simulador.latam-tools.com.br.evil.com",
    "https://evil-latam-tools.com.br",
    "https://mercado.latam-tools.com.br",
    "http://localhost:5173",
  ])("refuses origin %s", async (origin) => {
    expect((await send([event()], { origin })).status).toBe(403);
    expect(await rows()).toHaveLength(0);
  });

  it("counts a retried batch once", async () => {
    const e = event();
    await send([e]);
    await send([e]);
    expect(await rows()).toHaveLength(1);
  });

  it("uses the server's clock, keeping the distance between events", async () => {
    const wrong = Date.UTC(2001, 0, 1);
    await send([event({ t: wrong - 5000 }), event({ t: wrong })], { now: wrong });
    const [a, b] = (await rows()) as { ts: number }[];
    expect(Math.abs(b!.ts - Date.now())).toBeLessThan(5000);
    expect(b!.ts - a!.ts).toBe(5000);
  });

  it("drops a bad event without losing its neighbours", async () => {
    await send([event({ n: "Robert'); DROP TABLE events;--" }), event({ i: "nope" }), null, event({ d: { big: "x".repeat(5000) } })]);
    expect(await rows()).toMatchObject([{ name: "click", props: '{"truncated":true}' }]);
  });

  it("refuses malformed, oversized and overfull batches", async () => {
    expect((await send([], { body: { v: "x" } })).status).toBe(400);
    expect((await send(Array.from({ length: 51 }, () => event()))).status).toBe(400);
    expect((await send([], { body: { pad: "x".repeat(70_000) } })).status).toBe(413);
  });

  it("ignores crawlers", async () => {
    const r = await send([event()], { ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" });
    expect(r.status).toBe(204);
    expect(r.headers.get("Set-Cookie")).toBeNull();
    expect(await rows()).toHaveLength(0);
  });

  it("collapses a share token in the path and keeps the address of the pageview", async () => {
    const token = "N4Ig".repeat(30);
    await send([event({ n: "pageview", p: `/s/${token}/`, u: `${SITE}/s/${token}/` })]);
    expect(await rows()).toMatchObject([{ path: "/s/:token/", url: `${SITE}/s/${token}/` }]);
  });

  it("stops one IP that floods", async () => {
    const codes = [];
    for (let i = 0; i < 130; i++) codes.push((await send([])).status);
    expect(codes[0]).toBe(204);
    expect(codes.at(-1)).toBe(429);
  });

  it("accepts localhost only where it was switched on", async () => {
    const request = new Request(`${API}/api/ingest`, {
      method: "POST",
      headers: { Origin: "http://localhost:5173", "User-Agent": CHROME, "CF-Connecting-IP": `10.0.0.${ip}` },
      body: JSON.stringify({ v: V, s: S, now: Date.now(), e: [event()] }),
    });
    expect((await ingest(request, { ...env, ALLOW_LOCALHOST: "1" })).status).toBe(204);
    expect(await rows()).toMatchObject([{ project: "dev" }]);
  });
});

describe("consent", () => {
  const answer = (body: string, origin = SITE) =>
    SELF.fetch(`${API}/api/consent`, { method: "POST", headers: { Origin: origin }, body });
  it("remembers the answer for every site", async () => {
    const r = await answer("no");
    expect(r.status).toBe(204);
    expect(r.headers.get("Set-Cookie")).toMatch(/^lt_consent=no; .*Domain=latam-tools\.com\.br/);
  });
  it("takes only an answer, only from our sites", async () => {
    expect((await answer("yes; Domain=evil.com")).status).toBe(400);
    expect((await answer("yes", "https://example.com")).status).toBe(403);
  });
});

describe("access", () => {
  it.each(["/api/me", "/api/schema", "/api/dashboards", `/api/visitors/${V}`])("%s needs a token", async (path) => {
    expect((await call("GET", path, undefined, "")).status).toBe(401);
    expect((await call("GET", path, undefined, "wrong")).status).toBe(401);
    expect((await call("GET", path, undefined, "a.b.c")).status).toBe(401);
  });
  it("lets the agent token in, and sends no CORS header", async () => {
    const r = await call("GET", "/api/me");
    expect(await r.json()).toEqual({ caller: "agent" });
    expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("query", () => {
  it("binds the variables and groups by Brasília's day", async () => {
    await send([event(), event({ n: "pageview" })]);
    const sql = "SELECT day AS x, COUNT(*) AS value FROM events WHERE ts BETWEEN {{from}} AND {{to}} AND ({{project}} = '' OR project = {{project}}) GROUP BY 1;";
    const today = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const all = (await (await call("POST", "/api/query", { sql })).json()) as { rows: unknown };
    expect(all.rows).toEqual([{ x: today, value: 2 }]);
    const none = (await (await call("POST", "/api/query", { sql, project: "recap" })).json()) as { rows: unknown };
    expect(none.rows).toEqual([]);
  });

  it.each([
    "DELETE FROM events",
    "SELECT 1; DELETE FROM events",
    "SELECT 1) ; DELETE FROM events; --",
    "SELECT 1) UNION SELECT * FROM (SELECT 2",
    "WITH x AS (SELECT 1) DELETE FROM events",
    "WITH x AS (DELETE FROM events RETURNING *) SELECT * FROM x",
    "PRAGMA table_info(events)",
    "SELECT 1 /* open",
    "SELECT 'open",
    "REPLACE INTO events (id) VALUES ('x')",
  ])("cannot write: %s", async (sql) => {
    await send([event()]);
    expect((await call("POST", "/api/query", { sql })).status).toBe(400);
    expect(await rows()).toHaveLength(1);
  });

  it("is not confused by quotes, comments and a trailing --", async () => {
    const sql = "SELECT 'it''s ); fine' AS a, \"name\" AS b /* ) ; */ FROM visitors -- )\n UNION ALL SELECT ';', '(' --";
    const r = (await (await call("POST", "/api/query", { sql })).json()) as { rows: unknown };
    expect(r.rows).toEqual([{ a: ";", b: "(" }]);
  });

  it("says when it cut the answer short", async () => {
    await send([event(), event(), event()]);
    const r = (await (await call("POST", "/api/query", { sql: "SELECT id FROM events", limit: 2 })).json()) as {
      rows: unknown[];
      truncated: boolean;
    };
    expect(r.rows).toHaveLength(2);
    expect(r.truncated).toBe(true);
  });

  it("hands SQLite's own message back", async () => {
    const r = (await (await call("POST", "/api/query", { sql: "SELECT nope FROM events" })).json()) as { error: string };
    expect(r.error).toContain("nope");
  });
});

describe("dashboards", () => {
  const board = { title: "Teste", panels: [{ title: "Eventos", viz: "number", sql: "SELECT COUNT(*) AS value FROM events" }] };

  it("creates, replaces, protects against a stale copy and deletes", async () => {
    expect(await (await call("PUT", "/api/dashboards/teste", board)).json()).toMatchObject({ id: "teste", version: 1 });
    expect((await call("PUT", "/api/dashboards/teste", board)).status).toBe(409);
    expect(await (await call("PUT", "/api/dashboards/teste", { ...board, title: "Outro", version: 1 })).json()).toMatchObject({
      title: "Outro",
      version: 2,
    });
    expect((await call("PUT", "/api/dashboards/teste", { ...board, version: 1 })).status).toBe(409);
    expect((await call("DELETE", "/api/dashboards/teste")).status).toBe(204);
    expect((await call("GET", "/api/dashboards/teste")).status).toBe(404);
  });

  it("refuses a panel whose SQL does not compile, naming it", async () => {
    const r = await call("PUT", "/api/dashboards/ruim", { ...board, panels: [{ title: "Quebrado", viz: "line", sql: "SELECT x FROM nada" }] });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toContain("Quebrado");
  });

  it("ships default dashboards whose every panel runs", async () => {
    await send([event({ n: "pageview" }), event({ n: "error", d: { message: "x" } }), event({ n: "report_submitted", d: { issueId: "a" } })]);
    const boards = (await (await call("GET", "/api/dashboards")).json()) as { panels: { title: string; sql: string }[] }[];
    expect(boards.length).toBeGreaterThan(0);
    for (const panel of boards.flatMap((b) => b.panels)) {
      expect(panel.sql, `${panel.title} reads every click`).toMatch(/FROM visits|name = '/);
      const r = await call("POST", "/api/query", { sql: panel.sql });
      expect(r.status, `${panel.title}: ${await r.clone().text()}`).toBe(200);
    }
  });
});

describe("visitors", () => {
  it("returns one person's events across sites, oldest first", async () => {
    const now = Date.now();
    await send([event({ t: now - 9000, d: { text: "Reportar" } })], { now });
    await send([event({ n: "report_submitted", t: now, d: { issueId: "abc" } })], { now, origin: "https://issues.latam-tools.com.br" });
    const r = (await (await call("GET", `/api/visitors/${V}`)).json()) as { events: object[]; visitor: object };
    expect(r.visitor).toMatchObject({ id: V, first_project: "simulador" });
    expect(r.events).toMatchObject([
      { project: "simulador", props: { text: "Reportar" } },
      { project: "issues", props: { issueId: "abc" } },
    ]);
  });
  it("404s a stranger", async () => {
    expect((await call("GET", `/api/visitors/${S}`)).status).toBe(404);
  });
});

describe("summaries", () => {
  const H = 3_600_000;
  // The middle of an hour two days ago, so nothing here straddles an hour by accident.
  const noon = Math.floor(Date.now() / 86_400_000 - 2) * 86_400_000 + 15 * H + H / 2;
  const at = (now: number, events: unknown[], origin = SITE) =>
    ingest(
      new Request(`${API}/api/ingest`, {
        method: "POST",
        headers: { Origin: origin, "User-Agent": CHROME, "CF-Connecting-IP": `10.0.0.${ip}` },
        body: JSON.stringify({ v: V, s: S, now, e: events }),
      }),
      env,
      now,
    );
  const table = async (name: string) => (await env.DB.prepare(`SELECT * FROM ${name}`).all()).results;

  it("keeps one row per session and hour, and counts a retried batch once", async () => {
    const first = [
      event({ n: "pageview", t: noon, r: "https://www.google.com/search?q=x" }),
      event({ t: noon, d: { text: "Girar", n: 4 } }),
    ];
    await at(noon, first);
    await at(noon, first);
    await at(noon + 60_000, [...first, event({ n: "error", t: noon + 60_000 }), event({ n: "pageview", t: noon + 60_000, r: `${SITE}/` })]);
    await at(noon + H, [event({ t: noon + H })]);
    expect(await table("visits")).toMatchObject([
      { ts: noon - H / 2, project: "simulador", visitor_id: V, session_id: S, referrer: "www.google.com", pageviews: 2, clicks: 4, errors: 1 },
      { ts: noon + H / 2, referrer: null, pageviews: 0, clicks: 1, errors: 0 },
    ]);
  });

  it("does not believe an absurd number of clicks", async () => {
    await at(noon, [1e9, -5, "9", 2.5].map((n) => event({ t: noon, d: { text: "x", n } })));
    expect(await table("visits")).toMatchObject([{ clicks: 1003 }]);
    expect((await rows()).map((r) => r["props"]).sort()).toEqual(['{"text":"x","n":1000}', ...Array(3).fill('{"text":"x"}')].sort());
  });

  it("adds up the whole days once, and the panel joins them to today without counting twice", async () => {
    const now = Date.now();
    await at(noon, [event({ t: noon, d: { text: "Girar", n: 4 } }), event({ n: "pageview", t: noon, p: "/a" })]);
    await at(now, [event({ t: now, d: { text: "Girar" } })]);
    expect(await rollUp(env)).toBe(2);
    expect(await table("top_days")).toMatchObject([
      { name: "click", project: "simulador", label: "Girar", total: 4, visitors: 1 },
      { name: "pageview", label: "/a", total: 1, visitors: 1 },
    ]);
    const boards = (await (await call("GET", "/api/dashboards")).json()) as { panels: { title: string; sql: string }[] }[];
    const { sql } = boards.flatMap((b) => b.panels).find((p) => p.title === "Onde mais clicam")!;
    const r = (await (await call("POST", "/api/query", { sql, days: 7 })).json()) as { rows: object[] };
    expect(r.rows).toMatchObject([{ projeto: "simulador", onde: "Girar", cliques: 5 }]);
  });

  it("deletes the clicks long before the rest", async () => {
    await at(noon, [event({ t: noon }), event({ n: "pageview", t: noon })]);
    expect(await expire(env, noon + 31 * 86_400_000)).toBe(1);
    expect(await rows()).toMatchObject([{ name: "pageview" }]);
  });
});

it("describes every event name but the clicks", async () => {
  await send([event(), event({ n: "error" }), event({ n: "pageview" }), event({ n: "report_submitted" })]);
  const r = (await (await call("GET", "/api/schema")).json()) as { tables: object; events_last_7_days: { name: string }[] };
  expect(Object.keys(r.tables).sort()).toEqual(["events", "top_days", "visitors", "visits"]);
  expect(r.events_last_7_days.map((e) => e.name).sort()).toEqual(["error", "pageview", "report_submitted"]);
});

it("retention deletes only what is past the limit, and nothing on a bad setting", async () => {
  await send([event()]);
  expect(await expire({ ...env, RETENTION_DAYS: "oops" }, Date.now() + 1e12)).toBe(0);
  expect(await expire(env)).toBe(0);
  expect(await expire(env, Date.now() + 396 * 86_400_000)).toBe(1);
  expect(await rows()).toHaveLength(0);
});
