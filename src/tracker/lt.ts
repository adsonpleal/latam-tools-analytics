/**
 * lt.js -- the one script every latam-tools.com.br site loads:
 *
 *   <script defer src="https://analytics.latam-tools.com.br/lt.js"></script>
 *
 * That tag is the whole installation. Pageviews, clicks, choices and uncaught errors are captured
 * by themselves; the server tells the sites apart by their Origin. For anything more:
 *
 *   window.lt?.track("build_imported", { source: "replay" })
 *
 * It asks before anything else (see consent.ts): until the visitor accepts, no cookie is written
 * and no request leaves the page. A refusal leaves one cookie behind, the one that says "no".
 *
 * It never reads what somebody types. And it must never be the reason a site breaks: it has no
 * dependency, and every path into it is wrapped.
 */
import {
  CONSENT_COOKIE,
  COOKIE_MAX_AGE,
  MAX_EVENTS,
  MAX_PROPS,
  UUID,
  VISITOR_COOKIE,
  type WireBatch,
  type WireEvent,
} from "../shared/protocol";
import { ROOT_DOMAIN } from "../shared/sites";
import { ask, dismiss } from "./consent";

export type Lt = {
  track(name: string, props?: Record<string, unknown>): void;
  /** The visitor's id, the same one on every site. Null unless they accepted. */
  id(): string | null;
  /** Asks the cookie question again, so an answer can be changed. `[data-lt-consent]` does it too. */
  askConsent(): void;
};

declare global {
  interface Window {
    lt?: Lt;
  }
}

const SESSION_COOKIE = "lt_sid";
const SESSION_IDLE = 30 * 60;
const FLUSH_MS = 2000;
/** Clicks are 97% of everything and nobody is waiting for them, so they travel together. */
const CLICK_FLUSH_MS = 15_000;
const MAX_QUEUE = 200;
const MAX_ERRORS = 20;

function start(script: HTMLScriptElement): void {
  const endpoint = new URL("/api/ingest", script.src);
  const host = location.hostname;
  const ours = host === ROOT_DOMAIN || host.endsWith(`.${ROOT_DOMAIN}`);
  // A pull request's preview loads the production script too. It shows the notice, so it can be
  // reviewed there, but nothing is ever recorded: a preview is not a visit. The answer stays in
  // a cookie of that preview alone.
  const preview = /\.(web\.app|workers\.dev|pages\.dev)$/.test(host);
  // On a developer's machine it does nothing at all, or the notice would sit on top of every
  // site's browser tests. Localhost only talks to an analytics that is also local.
  if (!ours && !preview && !(host === "localhost" && endpoint.hostname === "localhost")) return;

  const scope = ours ? `; Domain=${ROOT_DOMAIN}; Secure` : "";
  const readCookie = (name: string): string | null => {
    const found = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
    return found ? found.slice(name.length + 1) : null;
  };
  const writeCookie = (name: string, value: string, maxAge: number) => {
    document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${scope}`;
  };
  /** The server refuses a batch whose ids are malformed, so a mangled cookie reads as no cookie. */
  const readId = (name: string): string | null => {
    const value = readCookie(name);
    return value && UUID.test(value) ? value : null;
  };

  const consent = () => readCookie(CONSENT_COOKIE);
  // Made up front but kept in memory: they only become cookies once the answer is yes.
  let visitor = readId(VISITOR_COOKIE) ?? crypto.randomUUID();
  let session = readId(SESSION_COOKIE) ?? crypto.randomUUID();

  // What happens on this page while the question is open waits here. Accepting sends it, refusing
  // throws it away, and leaving without answering loses it.
  let queue: WireEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = 0;

  /** A hash is a route only in the `#/` style. Any other is private to the page and stays there. */
  const route = () => (location.hash.startsWith("#/") ? location.hash.replace(/\?.*/, "") : "");
  const path = () => location.pathname + route();

  function push(name: string, props?: Record<string, unknown>, page?: { u: string; r?: string }) {
    const answer = consent();
    if (preview || answer === "no") return;
    if (answer === "yes") {
      visitor = readId(VISITOR_COOKIE) ?? visitor; // another tab may have settled the id first
      // The cookie is gone, so thirty idle minutes went by: this is another session.
      session = readId(SESSION_COOKIE) ?? crypto.randomUUID();
      writeCookie(SESSION_COOKIE, session, SESSION_IDLE); // every event pushes the end 30 min away
    }
    const d = props && JSON.stringify(props).length > MAX_PROPS ? { truncated: true } : props;
    const last = queue.at(-1);
    if (name === "click" && last?.n === "click" && last.p === path() && isRepeat(last.d, d)) {
      last.d = { ...last.d, n: Number(last.d?.["n"] ?? 1) + 1 };
    } else {
      queue.push({ i: crypto.randomUUID(), n: name, t: Date.now(), p: path(), ...page, ...(d ? { d } : {}) });
      if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    }
    if (answer !== "yes") return;
    if (queue.length >= 20) flush();
    else {
      const wait = name === "click" ? CLICK_FLUSH_MS : FLUSH_MS;
      if (timer !== undefined && due <= Date.now() + wait) return;
      clearTimeout(timer);
      due = Date.now() + wait;
      timer = setTimeout(flush, wait);
    }
  }

  /** The same button pressed again: one event that counts, `n`, instead of a row per press. */
  const isRepeat = (before: WireEvent["d"], now: WireEvent["d"]) =>
    JSON.stringify({ ...before, n: undefined }) === JSON.stringify({ ...now, n: undefined });

  function decide(accepted: boolean) {
    writeCookie(CONSENT_COOKIE, accepted ? "yes" : "no", COOKIE_MAX_AGE);
    if (preview) return;
    // The server writes the same cookie again, in the form Safari keeps for longer than a week.
    void fetch(new URL("/api/consent", endpoint), { method: "POST", body: accepted ? "yes" : "no", credentials: "include" }).catch(() => {});
    if (accepted) {
      // Written here only when missing: the server renews it on every flush, and writing over
      // that from JavaScript would put Safari's seven-day cap back on it.
      const known = readId(VISITOR_COOKIE);
      if (known) visitor = known;
      else writeCookie(VISITOR_COOKIE, visitor, COOKIE_MAX_AGE);
      writeCookie(SESSION_COOKIE, session, SESSION_IDLE);
      flush();
    } else {
      queue = [];
      writeCookie(VISITOR_COOKIE, "", 0);
      writeCookie(SESSION_COOKIE, "", 0);
      visitor = crypto.randomUUID(); // accepting later starts from nothing
    }
  }

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (consent() !== "yes") return;
    while (queue.length > 0) {
      const batch = queue.splice(0, MAX_EVENTS);
      let body = encode(batch);
      // `keepalive` refuses a body over 64 KiB. Give the rest back to the queue.
      while (new Blob([body]).size > 60_000 && batch.length > 1) {
        queue.unshift(...batch.splice(Math.ceil(batch.length / 2)));
        body = encode(batch);
      }
      // text/plain keeps this a "simple" request: no preflight, so half the round trips.
      fetch(endpoint, { method: "POST", body, keepalive: true, credentials: "include", headers: { "Content-Type": "text/plain" } })
        .then((r) => {
          if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
        })
        .catch(() => {
          // Offline, blocked, or the database was busy. Back to the queue for the next event to
          // carry; the ids make a duplicate harmless.
          queue = [...batch, ...queue].slice(-MAX_QUEUE);
        });
    }
  }
  const encode = (e: WireEvent[]) => JSON.stringify({ v: visitor, s: session, now: Date.now(), e } satisfies WireBatch);

  // --- Pageviews -----------------------------------------------------------

  let lastPath: string | null = null;
  function pageview() {
    if (path() === lastPath) return; // a filter in the query string is not another page
    const u = location.origin + location.pathname + location.search + (route() && location.hash);
    const r = lastPath === null ? document.referrer : location.origin + lastPath;
    lastPath = path();
    push("pageview", { title: document.title.slice(0, 120) }, { u: u.slice(0, 2048), ...(r ? { r: r.slice(0, 512) } : {}) });
  }
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History["pushState"]>) {
      original.apply(this, args);
      guard(pageview);
    };
  }
  addEventListener("popstate", () => guard(pageview));
  addEventListener("hashchange", () => guard(pageview));

  // --- Clicks and choices --------------------------------------------------

  const CLICKABLE =
    "a,button,summary,[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],input[type=submit],input[type=button],[data-lt],[data-lt-consent]";

  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

  /** `data-lt` names an element for good, so a dashboard survives the label being rewritten. */
  const labelOf = (el: Element) =>
    clean(el.getAttribute("data-lt")) ||
    clean(el.getAttribute("aria-label")) ||
    clean(el instanceof HTMLInputElement ? el.value : el.textContent) ||
    clean(el.getAttribute("title"));

  document.addEventListener(
    "click",
    (ev) =>
      guard(() => {
        const el = ev.target instanceof Element ? ev.target.closest(CLICKABLE) : null;
        if (el?.hasAttribute("data-lt-consent")) {
          ev.preventDefault();
          ask((accepted) => guard(() => decide(accepted)));
        }
        if (!el || el.closest("[data-lt-ignore]")) return;
        const props: Record<string, unknown> = { tag: el.tagName.toLowerCase(), text: labelOf(el) };
        if (el.id) props["id"] = el.id;
        // Without the hash: that is where the simulator hands a build over to the issue board.
        if (el instanceof HTMLAnchorElement && el.href) props["href"] = el.href.replace(/#.*/, "").slice(0, 300);
        push("click", props);
      }),
    true,
  );

  document.addEventListener(
    "change",
    (ev) =>
      guard(() => {
        const el = ev.target;
        if (!(el instanceof Element) || el.closest("[data-lt-ignore]")) return;
        const field = clean(el.getAttribute("data-lt") || el.getAttribute("aria-label") || el.getAttribute("name") || el.id);
        // Choices only. What goes into a text field is the person's and is never read.
        if (el instanceof HTMLSelectElement) push("change", { field, value: clean(el.selectedOptions[0]?.text) });
        else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
          push("change", { field: field || clean(el.labels?.[0]?.textContent), value: el.type === "radio" ? clean(el.value) : el.checked });
        }
      }),
    true,
  );

  // --- Errors --------------------------------------------------------------

  let errors = 0;
  function error(message: unknown, source: string, stack: unknown) {
    const text = String(message ?? "").slice(0, 300);
    // "Script error." is the browser hiding somebody else's script: nothing there to fix.
    // "ResizeObserver loop…" is the browser postponing a layout by one frame: nothing broke.
    if (!text || text === "Script error." || text.startsWith("ResizeObserver loop") || ++errors > MAX_ERRORS) return;
    push("error", { message: text, source, stack: String(stack ?? "").slice(0, 1500) });
  }
  addEventListener("error", (ev) =>
    guard(() => error(ev.message, `${ev.filename?.replace(/[?#].*/, "")}:${ev.lineno}:${ev.colno}`, ev.error?.stack)),
  );
  addEventListener("unhandledrejection", (ev) =>
    guard(() => error(ev.reason?.message ?? ev.reason, "promise", ev.reason?.stack)),
  );

  // `hidden` is the last event a phone reliably delivers; pagehide covers the desktop.
  document.addEventListener("visibilitychange", () =>
    guard(() => {
      if (document.visibilityState === "hidden") flush();
      else if (consent()) dismiss();
    }),
  );
  addEventListener("pagehide", () => guard(flush));

  window.lt = {
    track: (name, props) => guard(() => push(name, props)),
    id: () => (!preview && consent() === "yes" ? visitor : null),
    askConsent: () => guard(() => ask((accepted) => guard(() => decide(accepted)))),
  };
  pageview();
  // A response that was on its way when they refused can have put the id back.
  if (consent() === "no") writeCookie(VISITOR_COOKIE, "", 0);
  // Answered "yes" before, on any of the sites, but the id is gone (cleared, or expired).
  if (!preview && consent() === "yes" && !readId(VISITOR_COOKIE)) writeCookie(VISITOR_COOKIE, visitor, COOKIE_MAX_AGE);
  if (consent() !== "yes" && consent() !== "no") window.lt.askConsent();
}

/** Analytics failing is nobody's problem but ours: never let it reach the page. */
function guard(fn: () => void): void {
  try {
    fn();
  } catch {
    /* on purpose */
  }
}

guard(() => {
  const script = document.currentScript;
  if (script instanceof HTMLScriptElement && !window.lt) start(script);
});
