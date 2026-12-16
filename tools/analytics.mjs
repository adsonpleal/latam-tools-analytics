#!/usr/bin/env node
// The agent's way in. SQL and JSON come from a file or from stdin, never from the command line,
// so no shell gets to reinterpret the quotes.
//
//   node tools/analytics.mjs schema
//   node tools/analytics.mjs query q.sql [--days 7] [--project simulador]      (`-` reads stdin)
//   node tools/analytics.mjs boards
//   node tools/analytics.mjs board <id>
//   node tools/analytics.mjs put <id> board.json                               (create or replace)
//   node tools/analytics.mjs rm <id>
//   node tools/analytics.mjs visitor <uuid> [--until <epoch ms>] [--hours 24]
//
// The token comes from LATAM_ANALYTICS_TOKEN, or from the file `pnpm agent-token` wrote.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const BASE = process.env.LATAM_ANALYTICS_URL || "https://analytics.latam-tools.com.br";
const TOKEN_FILE = join(homedir(), ".claude", "latam-analytics", "token");

function token() {
  if (process.env.LATAM_ANALYTICS_TOKEN) return process.env.LATAM_ANALYTICS_TOKEN;
  try {
    return readFileSync(TOKEN_FILE, "utf8").trim();
  } catch {
    throw new Error(`no token: set LATAM_ANALYTICS_TOKEN, or run \`pnpm agent-token\` to create ${TOKEN_FILE}`);
  }
}

async function call(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token()}` }, body });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 1000)}`);
  return text ? JSON.parse(text) : { ok: true };
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { days: { type: "string" }, project: { type: "string" }, until: { type: "string" }, hours: { type: "string" } },
});
const [command, first, second] = positionals;
const need = (value, what) => {
  if (!value) throw new Error(`${command} needs ${what}`);
  return value;
};
const read = (file) => readFileSync(need(file, "a file, or - for stdin") === "-" ? 0 : file, "utf8");
const board = (id) => `/api/dashboards/${encodeURIComponent(need(id, "a dashboard id"))}`;

const commands = {
  schema: () => call("GET", "/api/schema"),
  boards: () => call("GET", "/api/dashboards"),
  board: () => call("GET", board(first)),
  put: () => call("PUT", board(first), read(second)),
  rm: () => call("DELETE", board(first)),
  query: () =>
    call("POST", "/api/query", JSON.stringify({ sql: read(first), days: Number(values.days) || 30, project: values.project ?? "" })),
  visitor: () => {
    const query = new URLSearchParams(Object.entries({ until: values.until, hours: values.hours }).filter(([, v]) => v));
    return call("GET", `/api/visitors/${encodeURIComponent(need(first, "a visitor id"))}?${query}`);
  },
};

try {
  if (!commands[command]) throw new Error(`usage: ${Object.keys(commands).join(" | ")}`);
  console.log(JSON.stringify(await commands[command](), null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
