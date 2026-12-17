/**
 * The cookie question, asked once for every site.
 *
 * It lives inside lt.js and not in each site because the answer is shared: it goes in a cookie of
 * the parent domain, so whoever answers on the simulator is not asked again on the issue board.
 *
 * The words and the behaviour are the same everywhere; the looks are each site's own. A site styles
 * `lt-consent::part(box | text | link | actions | button)` in its stylesheet, with its own
 * variables. What is below is only what a site that says nothing gets.
 *
 * Both answers are one click and look the same, which is why they share one part. A refusal that is harder to find than the
 * acceptance is not a free choice, and a consent that was not free does not count.
 */
const PRIVACY_URL = "https://latam-tools.com.br/privacidade";

const TEXT = {
  pt: {
    label: "Aviso de cookies",
    body: "Podemos usar cookies para entender como as ferramentas são usadas e corrigir erros mais rápido? Vale para todos os sites do latam-tools.com.br. Nada é vendido nem usado para anúncios.",
    more: "Saiba mais",
    yes: "Aceitar",
    no: "Recusar",
  },
  es: {
    label: "Aviso de cookies",
    body: "¿Podemos usar cookies para entender cómo se usan las herramientas y corregir errores más rápido? Vale para todos los sitios de latam-tools.com.br. Nada se vende ni se usa para anuncios.",
    more: "Más información",
    yes: "Aceptar",
    no: "Rechazar",
  },
  en: {
    label: "Cookie notice",
    body: "May we use cookies to understand how the tools are used and fix errors faster? This covers every latam-tools.com.br site. Nothing is sold or used for ads.",
    more: "Learn more",
    yes: "Accept",
    no: "Decline",
  },
};

const CSS = `
:host { all: initial; font-family: inherit; font-synthesis: inherit; color-scheme: inherit; }
section {
  position: fixed; z-index: 2147483647; left: 16px; right: 16px; bottom: 16px; margin: 0 auto; max-width: 560px;
  box-sizing: border-box; padding: 16px 18px; border-radius: 12px; border: 1px solid #3a4150;
  background: #171b23; color: #eef1f6; box-shadow: 0 10px 40px rgb(0 0 0 / .45);
  font-size: 14px; line-height: 1.5;
}
p { margin: 0 0 12px; }
a { color: #8ebcf5; }
div { display: flex; gap: 8px; flex-wrap: wrap; }
button {
  flex: 1 1 140px; min-height: 42px; padding: 8px 16px; border-radius: 8px; cursor: pointer;
  font: inherit; font-weight: 600; background: #2c3443; color: #fff; border: 1px solid #56617a;
}
button:hover { background: #3a4457; }
:focus-visible { outline: 2px solid #8ebcf5; outline-offset: 2px; }
@media print { section { display: none; } }
`;

let open: HTMLElement | null = null;

/** Takes the question off the screen: it was answered, here or in another tab. */
export function dismiss(): void {
  open?.remove();
  open = null;
}

/** Shows the question, or does nothing if it is already on screen. */
export function ask(answer: (accepted: boolean) => void): void {
  if (open) return;
  const lang = document.documentElement.lang.slice(0, 2);
  const t = TEXT[lang === "es" || lang === "en" ? lang : "pt"];

  const host = document.createElement("lt-consent");
  host.setAttribute("data-lt-ignore", ""); // the question is not part of what gets measured
  // A shadow root, so that a site's loose `button` or `p` rules only reach it on purpose.
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;

  const section = document.createElement("section");
  // Not a modal dialog: the tool underneath stays usable while the question waits.
  section.setAttribute("role", "region");
  section.setAttribute("aria-label", t.label);
  section.setAttribute("part", "box");
  const p = document.createElement("p");
  p.setAttribute("part", "text");
  const more = document.createElement("a");
  more.href = PRIVACY_URL;
  more.target = "_blank";
  more.rel = "noopener";
  more.textContent = t.more;
  more.setAttribute("part", "link");
  p.append(`${t.body} `, more);

  const buttons = document.createElement("div");
  buttons.setAttribute("part", "actions");
  for (const accepted of [false, true]) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("part", "button");
    button.textContent = accepted ? t.yes : t.no;
    button.dataset["answer"] = accepted ? "yes" : "no";
    button.addEventListener("click", () => {
      dismiss();
      answer(accepted);
    });
    buttons.append(button);
  }
  section.append(p, buttons);
  root.append(style, section);
  document.body.append(host);
  open = host;
}
