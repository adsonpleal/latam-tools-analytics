import { full, short, toNumber } from "../format";

type Props = { row: Record<string, unknown>; unit?: string | undefined; days: number };

export function StatTile({ row, unit, days }: Props) {
  const value = toNumber(row["value"]);
  const previous = row["previous"] === undefined || row["previous"] === null ? null : toNumber(row["previous"]);
  const change = previous ? Math.round(((value - previous) / previous) * 100) : null;
  return (
    <div className="stat">
      <p className="stat-value" title={full(value)}>
        {short(value)}
        {unit && <small>{unit}</small>}
      </p>
      {previous !== null && (
        <p className="stat-delta">
          {change === null
            ? "sem dados no período anterior"
            : `${change > 0 ? "▲ +" : change < 0 ? "▼ " : ""}${change}% vs. ${days === 1 ? "as 24 h anteriores" : `${days} dias anteriores`}`}
        </p>
      )}
    </div>
  );
}
