import { useEffect, useState } from "react";
import type { Dashboard } from "../shared/dashboards";
import { UUID } from "../shared/protocol";
import { PROJECTS } from "../shared/sites";
import { api, ApiError, type Slice } from "./api";
import { pastedToken, pasteToken, signIn, signOut, watchUser } from "./auth";
import { PanelCard } from "./PanelCard";
import { Link, navigate, useLocation } from "./router";
import { VisitorPage } from "./VisitorPage";

type Access = "checking" | "signed-out" | "denied" | "in";
const PERIODS = [1, 7, 30, 90, 365];

export function App() {
  const [access, setAccess] = useState<Access>("checking");
  const [problem, setProblem] = useState<string | null>(null);
  const [boards, setBoards] = useState<Dashboard[]>([]);

  async function enter() {
    try {
      setBoards(await api.dashboards());
      setAccess("in");
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status !== 401 && status !== 403) setProblem(e instanceof Error ? e.message : "Falhou");
      setAccess(status === 403 ? "denied" : "signed-out");
    }
  }

  useEffect(
    () =>
      watchUser((user) => {
        if (user || pastedToken()) void enter();
        else setAccess("signed-out");
      }),
    [],
  );

  if (access === "checking") return <p className="gate hint">Carregando…</p>;
  if (access === "in") return <Shell boards={boards} onSignOut={() => void signOut().then(() => setAccess("signed-out"))} />;
  return (
    <main className="gate">
      <h1>Analytics</h1>
      {access === "denied" && <p>Esta conta não tem acesso.</p>}
      {problem && <p className="problem">⚠ {problem}</p>}
      <button
        type="button"
        className="primary"
        onClick={() => {
          setProblem(null);
          signIn().catch((e: Error) => setProblem(e.message));
        }}
      >
        Entrar com Google
      </button>
      {access === "denied" && (
        <button type="button" className="quiet" onClick={() => void signOut()}>
          Sair
        </button>
      )}
      {location.hostname === "localhost" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pasteToken(String(new FormData(e.currentTarget).get("token")));
            void enter();
          }}
        >
          <input name="token" type="password" placeholder="AGENT_TOKEN de .dev.vars" aria-label="Token local" />
        </form>
      )}
    </main>
  );
}

function Shell({ boards, onSignOut }: { boards: Dashboard[]; onSignOut: () => void }) {
  const url = useLocation();
  const [, section, id] = url.pathname.split("/");
  const slice: Slice = {
    days: Number(url.searchParams.get("dias")) || 30,
    project: url.searchParams.get("projeto") ?? "",
  };
  const setParam = (key: string, value: string) => {
    const next = new URL(url);
    if (value) next.searchParams.set(key, value);
    else next.searchParams.delete(key);
    navigate(next.pathname + next.search, true);
  };
  const board = section === "d" ? boards.find((b) => b.id === id) : section ? undefined : boards[0];
  const visitor = section === "visitante" && id && UUID.test(id) ? id : null;

  return (
    <>
      <nav>
        <strong>Analytics</strong>
        {boards.map((b) => (
          <Link key={b.id} to={`/d/${b.id}`} current={b === board}>
            {b.title}
          </Link>
        ))}
        <button type="button" className="quiet" onClick={onSignOut}>
          Sair
        </button>
      </nav>
      <main>
        {visitor ? (
          <VisitorPage id={visitor} until={url.searchParams.get("ate")} />
        ) : !board ? (
          <p className="hint">Não existe painel neste endereço.</p>
        ) : (
          <>
            <h1>{board.title}</h1>
            {board.description && <p className="hint">{board.description}</p>}
            <div className="filters">
              <select aria-label="Período" value={slice.days} onChange={(e) => setParam("dias", e.target.value)}>
                {PERIODS.map((d) => (
                  <option key={d} value={d}>
                    {d === 1 ? "Últimas 24 horas" : `Últimos ${d} dias`}
                  </option>
                ))}
              </select>
              <select aria-label="Projeto" value={slice.project} onChange={(e) => setParam("projeto", e.target.value)}>
                <option value="">Todos os projetos</option>
                {PROJECTS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="cards">
              {board.panels.map((p, i) => (
                <PanelCard key={`${board.id}-${i}`} panel={p} slice={slice} />
              ))}
            </div>
          </>
        )}
      </main>
    </>
  );
}
