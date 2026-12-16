import { useEffect, useMemo, useRef, useState } from "react";
import { colorOf } from "../colors";
import { full, short, shortX, ticks, toNumber, toText } from "../format";

type Row = Record<string, unknown>;
const HEIGHT = 220;
const PAD = { top: 12, right: 14, bottom: 26, left: 44 };
const MAX_SERIES = 8;

/** Every day between the first and the last, so a day with no rows reads as zero, not as a shortcut. */
function fillDays(xs: string[]): string[] {
  if (xs.length < 2 || !xs.every((x) => /^\d{4}-\d\d-\d\d$/.test(x))) return xs;
  const out: string[] = [];
  const end = Date.parse(xs.at(-1)!);
  for (let t = Date.parse(xs[0]!); t <= end; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function LineChart({ rows, title }: { rows: Row[]; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const { xs, series, hidden } = useMemo(() => {
    const xs = fillDays([...new Set(rows.map((r) => toText(r["x"])))].sort());
    const index = new Map(xs.map((x, i) => [x, i]));
    const byName = new Map<string, number[]>();
    for (const r of rows) {
      const name = toText(r["series"] ?? "");
      if (!byName.has(name)) byName.set(
        name,
        xs.map(() => 0),
      );
      byName.get(name)![index.get(toText(r["x"]))!] = toNumber(r["value"]);
    }
    // Alphabetical, so the order -- and with it the colour of a series that has no fixed one --
    // does not change when the values do.
    const all = [...byName].sort(([a], [b]) => a.localeCompare(b));
    return {
      xs,
      series: all.slice(0, MAX_SERIES).map(([name, values], i) => ({ name, values, color: colorOf(name, i) })),
      hidden: Math.max(0, all.length - MAX_SERIES),
    };
  }, [rows]);
  // New data can be shorter than the point the crosshair was on.
  useEffect(() => setAt(null), [rows]);
  const cursor = at !== null && at < xs.length ? at : null;

  const scale = ticks(Math.max(...series.flatMap((s) => s.values), 0));
  const top = scale.at(-1)!;
  const plotW = Math.max(width - PAD.left - PAD.right, 10);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const px = (i: number) => PAD.left + (xs.length === 1 ? plotW / 2 : (i / (xs.length - 1)) * plotW);
  const py = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const every = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor(plotW / 64))));
  const legend = series.length > 1;

  const move = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left;
    const i = Math.round(((clientX - left - PAD.left) / plotW) * (xs.length - 1));
    setAt(Math.min(Math.max(i, 0), xs.length - 1));
  };

  return (
    <>
      {legend && (
        <ul className="legend">
          {series.map((s) => (
            <li key={s.name}>
              <i className="line-key" style={{ background: s.color }} />
              {s.name}
            </li>
          ))}
          {hidden > 0 && <li>+{hidden} só na tabela</li>}
        </ul>
      )}
      <div className="plot" ref={box}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}: gráfico de linhas. Use as setas para ler os valores.`}
          tabIndex={0}
          onPointerMove={(e) => move(e.clientX)}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            setAt((i) => Math.min(Math.max((i ?? (step > 0 ? -1 : xs.length)) + step, 0), xs.length - 1));
          }}
        >
          {scale.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={py(v)} y2={py(v)} className={v === 0 ? "axis" : "gridline"} />
              <text x={PAD.left - 8} y={py(v)} dy="0.32em" textAnchor="end">
                {short(v)}
              </text>
            </g>
          ))}
          {xs.map((x, i) =>
            i % every === 0 ? (
              <text key={x} x={px(i)} y={HEIGHT - 8} textAnchor="middle">
                {shortX(x)}
              </text>
            ) : null,
          )}
          {cursor !== null && (
            <line x1={px(cursor)} x2={px(cursor)} y1={PAD.top} y2={PAD.top + plotH} className="axis" />
          )}
          {series.map((s) => (
            <g key={s.name}>
              <polyline points={s.values.map((v, i) => `${px(i)},${py(v)}`).join(" ")} stroke={s.color} className="series" />
              {(cursor !== null || xs.length === 1) && (
                <circle cx={px(cursor ?? 0)} cy={py(s.values[cursor ?? 0]!)} r={4} fill={s.color} className="dot" />
              )}
            </g>
          ))}
        </svg>
        {cursor !== null && (
          <div
            className="tooltip"
            style={px(cursor) > width / 2 ? { right: width - px(cursor) + 12 } : { left: px(cursor) + 12 }}
          >
            <p>{shortX(xs[cursor]!)}</p>
            {[...series]
              .sort((a, b) => b.values[cursor]! - a.values[cursor]!)
              .map((s) => (
                <p key={s.name}>
                  <i className="line-key" style={{ background: s.color }} />
                  <strong>{full(s.values[cursor]!)}</strong> {legend && s.name}
                </p>
              ))}
          </div>
        )}
      </div>
    </>
  );
}
