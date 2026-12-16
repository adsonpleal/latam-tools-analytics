import { PROJECTS } from "../../shared/sites";
import { projectColor } from "../colors";
import { full, toNumber, toText } from "../format";

/** Horizontal, because the labels are names and names do not fit under a column. */
export function BarChart({ rows }: { rows: Record<string, unknown>[] }) {
  const max = Math.max(...rows.map((r) => toNumber(r["value"])), 0) || 1;
  // One measure is one colour. The exception is a chart whose bars ARE the projects, which keep
  // the colour they have everywhere else.
  const projects = rows.every((r) => (PROJECTS as string[]).includes(String(r["label"])));
  return (
    <ul className="bars">
      {rows.map((r, i) => {
        const label = toText(r["label"]);
        const value = toNumber(r["value"]);
        const background = projects ? projectColor(label) : "var(--series-1)";
        return (
          <li key={i} title={`${label}: ${full(value)}`}>
            <span className="bar-label">{label}</span>
            <span className="bar-track">
              <span className="bar" style={{ width: `${(value / max) * 100}%`, background }} />
              <span className="bar-value">{full(value)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
