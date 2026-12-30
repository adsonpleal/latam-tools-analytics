import { authenticate } from "./auth";
import { describe } from "./describe";
import { HttpError, type Env } from "./env";
import { consent, ingest } from "./ingest";
import { DAY, rollUp } from "./rollup";
import { deleteDashboard, getDashboard, listDashboards, putDashboard, runQuery, visitorTimeline } from "./queries";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "the body has to be a JSON object");
  return body as Record<string, unknown>;
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/ingest") return ingest(request, env);
  if (path === "/api/consent") return consent(request, env);
  if (path === "/api/health") return json({ ok: true });

  // Everything from here on reads, so everything from here on is authenticated. There are no CORS
  // headers below this line on purpose: no other website has any business reading this.
  const caller = await authenticate(request, env);
  const route = `${request.method} ${path}`;
  if (route === "GET /api/me") return json({ caller });
  if (route === "GET /api/schema") return json(await describe(env));
  if (route === "POST /api/query") return json(await runQuery(env, await bodyOf(request)));
  if (route === "GET /api/dashboards") return json(await listDashboards(env));

  const [, , collection, id, extra] = path.split("/");
  if (collection === "dashboards" && id && extra === undefined) {
    if (request.method === "GET") return json(await getDashboard(env, id));
    if (request.method === "PUT") return json(await putDashboard(env, id, await bodyOf(request)));
    if (request.method === "DELETE") {
      await deleteDashboard(env, id);
      return new Response(null, { status: 204 });
    }
  }
  if (collection === "visitors" && id && extra === undefined && request.method === "GET") {
    return json(await visitorTimeline(env, id, url.searchParams));
  }
  throw new HttpError(404, `no route for ${route}`);
}

/** In slices, because one DELETE over a whole day of events can outlive D1's time limit. */
export async function expire(env: Env, now = Date.now()): Promise<number> {
  const days = Number(env.RETENTION_DAYS);
  if (!Number.isFinite(days) || days < 30) return 0; // a typo here must not empty the database
  const cutoff = now - days * DAY;
  const slices = async (where: string, before: number) => {
    let total = 0;
    for (let i = 0; i < 100; i++) {
      const { meta } = await env.DB.prepare(
        `DELETE FROM events WHERE id IN (SELECT id FROM events WHERE ${where} ts < ?1 ORDER BY ts LIMIT 5000)`,
      )
        .bind(before)
        .run();
      if (meta.changes === 0) break;
      total += meta.changes;
    }
    return total;
  };
  let total = await slices("", cutoff);
  const clickDays = Number(env.CLICK_RETENTION_DAYS);
  if (clickDays >= 7) total += await slices("name = 'click' AND", now - clickDays * DAY);
  await env.DB.batch(
    ["DELETE FROM visitors WHERE last_seen < ?1", "DELETE FROM visits WHERE ts < ?1", "DELETE FROM top_days WHERE ts < ?1"].map((sql) =>
      env.DB.prepare(sql).bind(cutoff),
    ),
  );
  return total;
}

export default {
  async fetch(request, env) {
    try {
      return await api(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "internal error" }, 500);
    }
  },
  async scheduled(_controller, env) {
    // In this order: a click is only deleted once its day is in the totals.
    console.log(`totals: ${await rollUp(env)} days added`);
    console.log(`retention: ${await expire(env)} events deleted`);
  },
} satisfies ExportedHandler<Env>;
