import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

/** Three routes do not justify a routing library. */
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
addEventListener("popstate", notify);

export function navigate(to: string, replace = false): void {
  history[replace ? "replaceState" : "pushState"]({}, "", to);
  notify();
}

export function useLocation(): URL {
  // The address as one string, which React can compare.
  const href = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => location.href,
  );
  return new URL(href);
}

export function Link({ to, children, current }: { to: string; children: ReactNode; current?: boolean }) {
  // The period and the project follow the reader from one page to the next.
  const url = new URL(to, location.origin);
  for (const key of ["dias", "projeto"]) {
    const value = new URLSearchParams(location.search).get(key);
    if (value) url.searchParams.set(key, value);
  }
  const href = url.pathname + url.search;
  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };
  return (
    <a href={href} onClick={onClick} aria-current={current ? "page" : undefined}>
      {children}
    </a>
  );
}
