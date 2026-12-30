export type Env = {
  DB: D1Database;
  INGEST_LIMIT: RateLimit;
  /** Secret. Until it is set, nobody can sign in. */
  ADMIN_EMAIL?: string;
  FIREBASE_PROJECT: string;
  RETENTION_DAYS: string;
  CLICK_RETENTION_DAYS: string;
  ALLOW_LOCALHOST: string;
  /** Absent until `pnpm agent-token` runs; agents are simply refused until then. */
  AGENT_TOKEN?: string;
};

/** An error whose message is meant for the caller. Anything else becomes a bare 500. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
