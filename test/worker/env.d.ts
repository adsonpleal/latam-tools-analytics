declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("../../src/worker/index");
  }
  interface Env {
    DB: D1Database;
    INGEST_LIMIT: RateLimit;
    ADMIN_EMAIL: string;
    FIREBASE_PROJECT: string;
    RETENTION_DAYS: string;
    CLICK_RETENTION_DAYS: string;
    ALLOW_LOCALHOST: string;
    AGENT_TOKEN?: string;
    MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
