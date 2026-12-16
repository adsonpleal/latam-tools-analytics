import type { Dashboard, QueryResult } from "../shared/dashboards";
import { bearer } from "./auth";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${await bearer()}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new ApiError(r.status, data.error ?? `HTTP ${r.status}`);
  return data as T;
}

export type Slice = { days: number; project: string };

export type TimelineEvent = {
  ts: number;
  project: string;
  name: string;
  session_id: string;
  path: string;
  url: string | null;
  referrer: string | null;
  country: string | null;
  device: string;
  browser: string;
  os: string;
  props: Record<string, unknown>;
};
export type Timeline = {
  visitor: { id: string; first_seen: number; last_seen: number; first_project: string };
  events: TimelineEvent[];
};

export const api = {
  dashboards: () => call<Dashboard[]>("/api/dashboards"),
  query: (sql: string, slice: Slice) => call<QueryResult>("/api/query", { sql, ...slice }),
  visitor: (id: string, until: string | null) =>
    call<Timeline>(`/api/visitors/${id}${until ? `?until=${encodeURIComponent(until)}` : ""}`),
};
