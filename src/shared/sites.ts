/** The registrable domain every site hangs off. It is what makes one shared cookie possible. */
export const ROOT_DOMAIN = "latam-tools.com.br";

/**
 * Who may send events, keyed by hostname. The slugs match `projeto` on the issue board.
 *
 * `mercado` is absent on purpose: the tool was retired on 2026-12-03. Adding a site is one line
 * here plus the script tag on the site.
 */
export const SITES = {
  "latam-tools.com.br": "hub",
  "simulador.latam-tools.com.br": "simulador",
  "recap.latam-tools.com.br": "recap",
  "visuais.latam-tools.com.br": "visuais",
  "calc.latam-tools.com.br": "calc",
  "issues.latam-tools.com.br": "issues",
} as const;

export type Project = (typeof SITES)[keyof typeof SITES] | "dev";

export const PROJECTS: Project[] = [...Object.values(SITES)];

/** Resolves an `Origin` header to a project. Null is "not one of ours". */
export function projectOf(origin: string | null, allowLocalhost: boolean): Project | null {
  if (!origin) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null; // "null", from a sandboxed frame or a file:// page
  }
  if (url.protocol === "https:" && url.port === "" && Object.hasOwn(SITES, url.hostname)) {
    return SITES[url.hostname as keyof typeof SITES];
  }
  return allowLocalhost && url.hostname === "localhost" ? "dev" : null;
}
