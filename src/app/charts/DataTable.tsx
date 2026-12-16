import { UUID } from "../../shared/protocol";
import { full, toText, when } from "../format";
import { Link } from "../router";

/**
 * A link only to our own pages, because the cells hold text that visitors sent. And not when it
 * ends in `:12:3401`, which is the position of an error in a script and opens nothing.
 */
const OURS = /^https:\/\/([a-z]+\.)?latam-tools\.com\.br(\/(?!.*:\d+:\d+$)|$)/;
/** The two columns this table gives a meaning to. The others are named by whoever wrote the query. */
const HEADING: Record<string, string> = { ts: "quando", visitor_id: "visitante" };
const isTime = (column: string) => column === "ts" || column.endsWith("_ts");

function Cell({ column, value }: { column: string; value: unknown }) {
  if (typeof value === "number") return <>{isTime(column) ? when(value) : full(value)}</>;
  const text = toText(value);
  if (column === "visitor_id" && UUID.test(text)) return <Link to={`/visitante/${text}`}>{text.slice(0, 8)}</Link>;
  if (!OURS.test(text)) return <>{text}</>;
  return (
    <a href={text} target="_blank" rel="noreferrer">
      {text.replace("https://", "")}
    </a>
  );
}

export function DataTable({ columns, rows }: { columns: string[]; rows: Record<string, unknown>[] }) {
  const align = (c: string) =>
    !isTime(c) && rows.every((r) => r[c] === null || typeof r[c] === "number") ? "num" : undefined;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} className={align(c)}>
                {HEADING[c] ?? c.replace(/_ts$/, "").replaceAll("_", " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c} className={align(c)}>
                  <Cell column={c} value={r[c]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
