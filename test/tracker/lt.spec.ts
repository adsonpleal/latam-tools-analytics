import { readFileSync } from "node:fs";
import { CookieJar, JSDOM } from "jsdom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WireBatch } from "../../src/shared/protocol";

const bundle = readFileSync(new URL("../../dist/lt.js", import.meta.url), "utf8");

type Site = { window: JSDOM["window"]; sent: WireBatch[]; flush: () => WireBatch["e"]; calls: unknown[][] };

const ROOT = "https://latam-tools.com.br/";
/** A visitor who already answered the cookie question. */
function answered(answer: "yes" | "no" = "yes") {
  const jar = new CookieJar();
  jar.setCookieSync(`lt_consent=${answer}; Domain=latam-tools.com.br; Path=/; Secure`, ROOT);
  return jar;
}

/** Loads the built script into a page, the way a site does, with the network replaced. */
function open(url: string, { body = "", jar = answered(), src = "https://analytics.latam-tools.com.br/lt.js", online = true } = {}): Site {
  const dom = new JSDOM(`<!doctype html><title>T</title><body>${body}</body>`, { url, cookieJar: jar, runScripts: "outside-only" });
  const { window } = dom;
  const sent: WireBatch[] = [];
  const calls: unknown[][] = [];
  const state = { online };
  Object.assign(window, {
    fetch: (...args: unknown[]) => {
      calls.push(args);
      if (!state.online) return Promise.reject(new Error("offline"));
      if (String(args[0]).endsWith("/api/ingest")) sent.push(JSON.parse((args[1] as { body: string }).body) as WireBatch);
      return Promise.resolve({ status: 204 });
    },
  });
  if (!window.crypto.randomUUID) Object.defineProperty(window.crypto, "randomUUID", { value: () => crypto.randomUUID() });
  const script = window.document.createElement("script");
  script.setAttribute("src", src);
  Object.defineProperty(window.document, "currentScript", { value: script, configurable: true });
  window.eval(bundle);
  return {
    window,
    sent,
    calls,
    flush: () => {
      window.dispatchEvent(new window.Event("pagehide"));
      return sent.flatMap((b) => b.e);
    },
  };
}

beforeEach(() => vi.useRealTimers());

const banner = (site: Site) => site.window.document.querySelector("body > [data-lt-ignore]")?.shadowRoot ?? null;
const reply = (site: Site, answer: "yes" | "no") =>
  banner(site)!.querySelector<HTMLButtonElement>(`[data-answer=${answer}]`)!.click();

describe("consent", () => {
  it("writes no cookie and sends nothing until there is an answer", () => {
    const site = open("https://visuais.latam-tools.com.br/", { jar: new CookieJar() });
    expect(banner(site)).not.toBeNull();
    site.window.lt!.track("something");
    expect(site.flush()).toEqual([]);
    expect(site.calls).toEqual([]);
    expect(site.window.document.cookie).toBe("");
    expect(site.window.lt!.id()).toBeNull();
  });

  it("accepting sends what this page was holding, and is not asked again on any site", () => {
    const jar = new CookieJar();
    const site = open("https://visuais.latam-tools.com.br/", { jar });
    site.window.lt!.track("something");
    reply(site, "yes");
    expect(banner(site)).toBeNull();
    expect(site.sent.flatMap((b) => b.e).map((e) => e.n)).toEqual(["pageview", "something"]);
    expect(site.calls.map((c) => [String(c[0]), (c[1] as { body: string }).body])[0]).toEqual([
      "https://analytics.latam-tools.com.br/api/consent",
      "yes",
    ]);
    const next = open("https://calc.latam-tools.com.br/", { jar });
    expect(banner(next)).toBeNull();
    expect(next.window.lt!.id()).toBe(site.window.lt!.id());
  });

  it("refusing throws it away, stays refused everywhere and leaves no id", () => {
    const jar = new CookieJar();
    const site = open("https://visuais.latam-tools.com.br/", { jar });
    reply(site, "no");
    site.window.lt!.track("something");
    expect(site.flush()).toEqual([]);
    expect(site.window.document.cookie).toBe("lt_consent=no");
    const next = open("https://recap.latam-tools.com.br/", { jar });
    expect(banner(next)).toBeNull();
    expect(next.flush()).toEqual([]);
  });

  it("lets somebody who accepted change their mind, from any [data-lt-consent]", () => {
    const site = open("https://latam-tools.com.br/privacidade", { body: "<button data-lt-consent>Mudar</button>" });
    expect(site.window.lt!.id()).not.toBeNull();
    (site.window.document.querySelector("[data-lt-consent]") as HTMLElement).click();
    reply(site, "no");
    expect(site.window.lt!.id()).toBeNull();
    expect(site.window.document.cookie).toBe("lt_consent=no");
    expect(site.flush()).toEqual([]);
  });

  it.each([
    "https://issues-latam-tools--pr14-claude-analytics-53x2o3fx.web.app/",
    "https://pr-15-ragnarecap.example.workers.dev/",
  ])("asks on a preview, remembers the answer there and records nothing: %s", (url) => {
    for (const answer of ["yes", "no"] as const) {
      const jar = new CookieJar();
      const site = open(url, { jar, body: "<button>x</button>" });
      reply(site, answer);
      site.window.document.querySelector("button")!.click();
      site.window.lt!.track("something");
      expect(site.flush()).toEqual([]);
      expect(site.calls).toEqual([]);
      expect(site.window.lt!.id()).toBeNull();
      expect(site.window.document.cookie).toBe(`lt_consent=${answer}`);
      expect(banner(open(url, { jar }))).toBeNull();
    }
  });

  it("leaves its looks to the site, with the same part for both answers", () => {
    const site = open("https://visuais.latam-tools.com.br/", { jar: new CookieJar() });
    const root = site.window.document.querySelector("lt-consent")!.shadowRoot!;
    expect([...root.querySelectorAll("[part]")].map((e) => e.getAttribute("part"))).toEqual(["box", "text", "link", "actions", "button", "button"]);
  });

  it("asks in the language of the page", () => {
    const site = open("https://simulador.latam-tools.com.br/", { jar: new CookieJar() });
    expect(banner(site)!.textContent).toContain("Recusar");
    reply(site, "no");
    site.window.document.documentElement.lang = "es-419";
    site.window.lt!.askConsent();
    expect(banner(site)!.textContent).toContain("Rechazar");
  });
});

describe("identity", () => {
  it("is the same across sites and in the same session", () => {
    const jar = answered();
    const a = open("https://simulador.latam-tools.com.br/", { jar });
    a.flush();
    const b = open("https://issues.latam-tools.com.br/novo?projeto=simulador", { jar });
    b.flush();
    expect(a.window.lt!.id()).toMatch(/^[0-9a-f-]{36}$/);
    expect(b.window.lt!.id()).toBe(a.window.lt!.id());
    expect(b.sent[0]!.v).toBe(a.sent[0]!.v);
    expect(b.sent[0]!.s).toBe(a.sent[0]!.s);
  });

  it("is one even when two tabs were open before the answer", () => {
    const jar = new CookieJar();
    const a = open("https://simulador.latam-tools.com.br/", { jar });
    const b = open("https://visuais.latam-tools.com.br/", { jar });
    reply(a, "yes");
    b.window.lt!.track("later");
    b.flush();
    expect(b.sent[0]!.v).toBe(a.sent[0]!.v);
  });
});

it.each(["http://localhost:5173/", "http://127.0.0.1:4200/", "https://notlatam-tools.com.br/", "https://web.app.example.com/"])(
  "does nothing on %s",
  (url) => {
    const site = open(url);
    expect(site.window.lt).toBeUndefined();
    expect(site.flush()).toEqual([]);
  },
);

it("sends a simple, credentialed request that survives the page closing", () => {
  const site = open("https://latam-tools.com.br/");
  site.flush();
  expect(String(site.calls[0]![0])).toBe("https://analytics.latam-tools.com.br/api/ingest");
  expect(site.calls[0]![1]).toMatchObject({ keepalive: true, credentials: "include", headers: { "Content-Type": "text/plain" } });
});

describe("pageviews", () => {
  it("counts the load and each new path, not a change of filter", () => {
    const site = open("https://issues.latam-tools.com.br/?projeto=calc#build=SECRET");
    site.window.history.pushState({}, "", "/?projeto=recap");
    site.window.history.pushState({}, "", "/t/abc");
    const views = site.flush().filter((e) => e.n === "pageview");
    expect(views.map((v) => v.p)).toEqual(["/", "/t/abc"]);
    expect(views[0]!.u).toBe("https://issues.latam-tools.com.br/?projeto=calc");
    expect(JSON.stringify(views)).not.toContain("SECRET");
  });
});

describe("clicks and choices", () => {
  const body = `
    <a id="r" href="https://issues.latam-tools.com.br/novo?projeto=simulador#build=abc"><span>Reportar  um
      problema</span></a>
    <button data-lt="salvar-build">Salvar</button>
    <div data-lt-ignore><button>Oculto</button></div>
    <p>texto</p>
    <select name="classe"><option>Magus</option><option>Cardeal</option></select>
    <input name="nick" type="text"><input name="pvp" type="checkbox">`;

  it("records the label and the address without its hash, and skips what is marked", () => {
    const { window, flush } = open("https://simulador.latam-tools.com.br/", { body });
    const $ = (s: string) => window.document.querySelector(s) as HTMLElement;
    window.document.addEventListener("click", (e) => e.preventDefault());
    $("a span").click();
    $("[data-lt]").click();
    $("[data-lt-ignore] button").click();
    $("p").click();
    const clicks = flush().filter((e) => e.n === "click");
    expect(clicks.map((c) => c.d)).toEqual([
      { tag: "a", text: "Reportar um problema", id: "r", href: "https://issues.latam-tools.com.br/novo?projeto=simulador" },
      { tag: "button", text: "salvar-build" },
    ]);
  });

  it("counts the same button pressed in a row as one event, until something else happens", () => {
    const { window, flush } = open("https://visuais.latam-tools.com.br/", { body: "<button>Girar</button><button>Cor</button>" });
    const [turn, color] = [...window.document.querySelectorAll("button")] as HTMLElement[];
    for (const b of [turn!, turn!, turn!, color!, turn!]) b.click();
    expect(flush().filter((e) => e.n === "click").map((c) => c.d)).toEqual([
      { tag: "button", text: "Girar", n: 3 },
      { tag: "button", text: "Cor" },
      { tag: "button", text: "Girar" },
    ]);
  });

  it("lets clicks wait for company, but nothing else", () => {
    vi.useFakeTimers();
    const site = open("https://visuais.latam-tools.com.br/", { body: "<button>Girar</button>" });
    site.flush(); // the pageview, with jsdom's own timers
    Object.assign(site.window, { setTimeout, clearTimeout });
    const sent = () => site.sent.flatMap((b) => b.e).filter((e) => e.n !== "pageview").map((e) => e.n);
    site.window.document.querySelector("button")!.click();
    vi.advanceTimersByTime(5000);
    expect(sent()).toEqual([]);
    site.window.lt!.track("report_submitted");
    vi.advanceTimersByTime(2000);
    expect(sent()).toEqual(["click", "report_submitted"]);
    site.window.document.querySelector("button")!.click();
    vi.advanceTimersByTime(15_000);
    expect(sent()).toHaveLength(3);
  });

  it("records a choice and never what was typed", () => {
    const { window, flush } = open("https://simulador.latam-tools.com.br/", { body });
    const fire = (s: string, change: (el: never) => void) => {
      const el = window.document.querySelector(s)!;
      change(el as never);
      el.dispatchEvent(new window.Event("change", { bubbles: true }));
    };
    fire("select", (el: HTMLSelectElement) => (el.selectedIndex = 1));
    fire("[name=pvp]", (el: HTMLInputElement) => (el.checked = true));
    fire("[name=nick]", (el: HTMLInputElement) => (el.value = "Segredo"));
    const events = flush();
    expect(events.filter((e) => e.n === "change").map((c) => c.d)).toEqual([
      { field: "classe", value: "Cardeal" },
      { field: "pvp", value: true },
    ]);
    expect(JSON.stringify(events)).not.toContain("Segredo");
  });
});

it("reports uncaught errors, up to a ceiling", () => {
  const { window, flush } = open("https://visuais.latam-tools.com.br/");
  for (let i = 0; i < 30; i++) {
    window.dispatchEvent(new window.ErrorEvent("error", { message: `boom ${i}`, filename: "https://x/app.js?v=1", lineno: 3, colno: 7 }));
  }
  const errors = flush().filter((e) => e.n === "error");
  expect(errors).toHaveLength(20);
  expect(errors[0]!.d).toMatchObject({ message: "boom 0", source: "https://x/app.js:3:7" });
});

it("does not report the browser's own harmless warnings", () => {
  const { window, flush } = open("https://simulador.latam-tools.com.br/");
  for (const message of ["Script error.", "ResizeObserver loop completed with undelivered notifications."]) {
    window.dispatchEvent(new window.ErrorEvent("error", { message }));
  }
  expect(flush().filter((e) => e.n === "error")).toEqual([]);
});

it("keeps what the server was too busy to take", async () => {
  const site = open("https://latam-tools.com.br/");
  let status = 500;
  Object.assign(site.window, {
    fetch: (_: unknown, init: { body: string }) => {
      if (status < 500) site.sent.push(JSON.parse(init.body) as WireBatch);
      return Promise.resolve({ status });
    },
  });
  site.flush();
  await new Promise((r) => setTimeout(r, 0));
  status = 204;
  expect(site.flush().map((e) => e.n)).toEqual(["pageview"]);
});

it("keeps events while offline and sends them later, with the same ids", async () => {
  const site = open("https://latam-tools.com.br/", { online: false });
  site.flush();
  await new Promise((r) => setTimeout(r, 0));
  const failed = JSON.parse((site.calls[0]![1] as { body: string }).body) as WireBatch;
  Object.assign(site.window, {
    fetch: (_: unknown, init: { body: string }) => {
      site.sent.push(JSON.parse(init.body) as WireBatch);
      return Promise.resolve({ status: 204 });
    },
  });
  site.window.lt!.track("later");
  const events = site.flush();
  expect(events.map((e) => e.n)).toEqual(["pageview", "later"]);
  expect(events[0]!.i).toBe(failed.e[0]!.i);
});
