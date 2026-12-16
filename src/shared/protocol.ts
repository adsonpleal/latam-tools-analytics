/** What lt.js posts to /api/ingest. Short keys: this travels on every flush. */
export type WireEvent = {
  /** UUID minted in the browser, so a retry cannot count twice. */
  i: string;
  n: string;
  /** Date.now() in the browser. */
  t: number;
  p: string;
  u?: string;
  r?: string;
  d?: Record<string, unknown>;
};

export type WireBatch = {
  v: string;
  s: string;
  /** The browser's clock at send time; the server uses it to correct every `t`. */
  now: number;
  e: WireEvent[];
};

export const MAX_EVENTS = 50;
/** The browser refuses a keepalive body over 64 KiB, so the server has no reason to take one. */
export const MAX_BODY = 64 * 1024;
/** Per event, as JSON. Over it the event is kept and its props are not. */
export const MAX_PROPS = 4096;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const VISITOR_COOKIE = "lt_id";
/** "yes" or "no". Absent means nobody asked yet, which is treated as a no that still asks. */
export const CONSENT_COOKIE = "lt_consent";
/** 400 days is the longest life browsers grant a cookie. */
export const COOKIE_MAX_AGE = 400 * 86400;
