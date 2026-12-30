# latam-tools-analytics

Product analytics for the [latam-tools.com.br](https://latam-tools.com.br) sites: one script the
sites load, one Cloudflare Worker that stores what it sends, and dashboards that agents build.

**<https://analytics.latam-tools.com.br>** (one Google account only)

```
 simulador  recap  visuais  calc  hub  issues
      └───────┴──────┴──┬───┴─────┴─────┘
                     lt.js                      asks for consent, then sends events
                        │  POST /api/ingest     no key: checked by Origin, rate-limited
                        ▼
                 Worker + D1 (SQLite)
                   ▲            ▲
   Google sign-in  │            │  bearer token
              dashboard       agents            read-only SQL, dashboards as JSON
```

## Adding a site

One line in `src/shared/sites.ts`, and this in the site's `<head>`, before its own scripts:

```html
<script defer src="https://analytics.latam-tools.com.br/lt.js"></script>
```

Pageviews, clicks, choices in selects and checkboxes, and uncaught errors are captured from then
on. Typed text never is. On a pull request's preview URL the cookie
notice shows and can be answered, but nothing is recorded. On localhost the script does nothing.

| In the page | What it does |
|---|---|
| `window.lt?.track(name, props)` | a custom event |
| `window.lt?.id()` | the visitor's id, or `null` without consent |
| `data-lt="name"` | names an element, so its label can change without breaking a dashboard |
| `data-lt-ignore` | nothing inside is captured |
| `data-lt-consent` | clicking it asks the cookie question again |

The cookie notice wears the site's own design. Style it in the site's stylesheet, with the site's
variables, through its parts: `box`, `text`, `link`, `actions` and `button`.

```css
lt-consent::part(box) { background: var(--surface); border-radius: var(--radius); }
```

The two answers share the `button` part on purpose: refusing has to be as easy to see as accepting.

## Who can do what

**Sending** needs no key. A key inside a public page is public, so it would only look like
security. The Worker accepts an event when its `Origin` is one of our sites. Browsers set that
header and pages cannot forge it, so no other website can send events through its visitors. A
script outside a browser can forge it, which is why there is also a rate limit, and why **an
event is a claim and not a proof**. CORS alone would not do: it decides who reads the answer, not
who sends the request.

**Reading** is authenticated: a Firebase ID token whose verified e-mail is `ADMIN_EMAIL`, or the
agent token. D1 has no read-only role, so `src/worker/sql.ts` runs every query inside
`SELECT * FROM ( … )`, where SQLite's grammar accepts nothing that writes.

## Identity and consent

`lt_id` is a random UUID in a cookie of the parent domain, so it is the same on every site. It
exists only after the visitor accepts the notice, and the answer is also shared: asked once, valid
everywhere. Refusing deletes the id. No IP address is stored. Clicks are deleted after 30 days, everything else
after 395.

A report on the issue board carries the id, which is what ties a card to what happened before it.

## What is stored

| Table | One row per | Kept |
|---|---|---|
| `events` | thing somebody did. 97% are clicks, so filter by `name` | 395 days, clicks 30 |
| `visits` | session, project and hour, with its counts. Written along with the events | 395 days |
| `top_days` | page or button, per day: the 300 most used of each project. Added every night | 395 days |
| `visitors` | person | 395 days after the last visit |

Panels read `visits` and `top_days`. A query over all of `events` can overload the database.

## Development

```
cp .dev.vars.example .dev.vars
pnpm install
pnpm dev          # http://localhost:8791, sign in with the AGENT_TOKEN of .dev.vars
pnpm test
```

## First deploy

1. `pnpm exec wrangler login`
2. `pnpm exec wrangler d1 create latam-analytics`, and put the id in `wrangler.jsonc`
3. `pnpm migrate:remote`
4. `pnpm build`, then `pnpm exec wrangler deploy`
5. `pnpm exec wrangler secret put ADMIN_EMAIL` (the Google account that may sign in) and `pnpm agent-token`
6. Firebase console, project `issues-latam-tools`: Authentication, Settings, Authorized domains,
   add `analytics.latam-tools.com.br`
7. For deploys from `main`: the `CLOUDFLARE_API_TOKEN` (Workers and D1 edit) and
   `CLOUDFLARE_ACCOUNT_ID` secrets in the GitHub repository

Deploy this **before** the sites start loading `lt.js`.
