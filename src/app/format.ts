const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const ZONE = "America/Sao_Paulo";
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: ZONE });
const time = new Intl.DateTimeFormat("pt-BR", { timeStyle: "medium", timeZone: ZONE });

export const full = (n: number) => int.format(n);
export const short = (n: number) => (Math.abs(n) < 10_000 ? int.format(n) : compact.format(n));
export const when = (ms: number) => dateTime.format(ms);
export const clock = (ms: number) => time.format(ms);

/** `2026-12-16` -> `16/12`; `2026-12-16 14:00` -> `16/12 14h`. Anything else is left as it is. */
export function shortX(x: string): string {
  const m = /^\d{4}-(\d\d)-(\d\d)(?: (\d\d):00)?$/.exec(x);
  return m ? `${m[2]}/${m[1]}${m[3] ? ` ${m[3]}h` : ""}` : x;
}

export const toNumber = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
export const toText = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

/** Clean tick values from 0 up to at least `max`. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max([1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!, Number.isInteger(max) ? 1 : 0);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
}
