import { Fragment, useEffect, useState } from "react";
import { api, type Timeline, type TimelineEvent } from "./api";
import { projectColor } from "./colors";
import { clock, toText, when } from "./format";

const LABEL: Record<string, string> = {
  pageview: "abriu",
  click: "clicou em",
  change: "escolheu",
  error: "⚠ erro",
  report_submitted: "enviou um relato",
};

function Detail({ e }: { e: TimelineEvent }) {
  const p = e.props;
  if (e.name === "pageview") return <>{toText(e.path)}</>;
  if (e.name === "click") return <>{`“${toText(p["text"])}”${p["n"] ? ` × ${toText(p["n"])}` : ""}`}</>;
  if (e.name === "change") return <>{`${toText(p["field"])} = ${toText(p["value"])}`}</>;
  if (e.name !== "error") return <code>{JSON.stringify(p)}</code>;
  return (
    <details>
      <summary>{toText(p["message"])}</summary>
      <pre>{`${toText(p["source"])}\n${toText(p["stack"])}`}</pre>
    </details>
  );
}

/** Everything one person did, on every site. `?ate=` stops it at the moment of a report. */
export function VisitorPage({ id, until }: { id: string; until: string | null }) {
  const [data, setData] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    setError(null);
    api.visitor(id, until).then(setData, (e: Error) => setError(e.message));
  }, [id, until]);

  if (error) {
    return <p className="problem">⚠ {error === "no such visitor" ? "Nenhum evento deste visitante." : error}</p>;
  }
  if (!data) return <p className="hint">Carregando…</p>;
  const last = data.events.at(-1);
  return (
    <section className="card">
      <header>
        <h2>Visitante {id.slice(0, 8)}</h2>
      </header>
      <p className="hint">
        Desde {when(data.visitor.first_seen)}, chegou por {data.visitor.first_project}
        {last && ` · ${last.browser} no ${last.os} (${last.device})${last.country ? ` · ${last.country}` : ""}`}
        {until && ` · até ${when(Number(until))}`}
      </p>
      {data.events.length === 0 && <p className="hint">Nada neste período.</p>}
      <ol className="timeline">
        {data.events.map((e, i) => (
          <Fragment key={i}>
            {e.session_id !== data.events[i - 1]?.session_id && <li className="session">Sessão de {when(e.ts)}</li>}
            <li className={e.name === "error" ? "failed" : undefined}>
              <time>{clock(e.ts)}</time>
              <span className="where">
                <i className="dot-key" style={{ background: projectColor(e.project) }} />
                {e.project}
              </span>
              <div className="what">
                <strong>{LABEL[e.name] ?? e.name}</strong> <Detail e={e} />
              </div>
            </li>
          </Fragment>
        ))}
      </ol>
    </section>
  );
}
