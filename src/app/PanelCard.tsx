import { useEffect, useState, type CSSProperties } from "react";
import type { Panel, QueryResult } from "../shared/dashboards";
import { api, type Slice } from "./api";
import { BarChart } from "./charts/BarChart";
import { DataTable } from "./charts/DataTable";
import { LineChart } from "./charts/LineChart";
import { StatTile } from "./charts/StatTile";

export function PanelCard({ panel, slice }: { panel: Panel; slice: Slice }) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [asTable, setAsTable] = useState(false);
  const { days, project } = slice;

  useEffect(() => {
    let stale = false;
    setLoading(true);
    api
      .query(panel.sql, { days, project })
      .then((r) => !stale && (setResult(r), setError(null)))
      .catch((e: Error) => !stale && setError(e.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [panel.sql, days, project]);

  const body = () => {
    if (error) return <p className="problem">⚠ {error}</p>;
    if (!result) return <p className="hint">Carregando…</p>;
    if (result.rows.length === 0) return <p className="hint">Nada neste período.</p>;
    if (panel.viz === "number") return <StatTile row={result.rows[0]!} unit={panel.unit} days={days} />;
    if (panel.viz === "table" || asTable) return <DataTable columns={result.columns} rows={result.rows} />;
    if (panel.viz === "line") return <LineChart rows={result.rows} title={panel.title} />;
    return <BarChart rows={result.rows} />;
  };

  const chart = panel.viz === "line" || panel.viz === "bar";
  return (
    <section className="card" style={{ "--span": panel.width ?? 6 } as CSSProperties} aria-busy={loading}>
      <header>
        <h2>{panel.title}</h2>
        {chart && result && result.rows.length > 0 && (
          <button type="button" className="quiet" onClick={() => setAsTable(!asTable)}>
            {asTable ? "Gráfico" : "Tabela"}
          </button>
        )}
      </header>
      {panel.description && <p className="hint">{panel.description}</p>}
      {/* The previous answer stays, dimmed, while the next one loads: no skeleton and no jump. */}
      <div className={loading && result ? "body stale" : "body"}>
        {body()}
        {result?.truncated && <p className="hint">Mostrando só as primeiras {result.rows.length} linhas.</p>}
      </div>
    </section>
  );
}
