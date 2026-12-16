import { HttpError, type Env } from "./env";

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

type Jwk = JsonWebKey & { kid: string };
let cachedKeys: { keys: Jwk[]; until: number } | null = null;

async function googleKeys(now: number): Promise<Jwk[]> {
  if (cachedKeys && cachedKeys.until > now) return cachedKeys.keys;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new HttpError(503, "could not fetch Google's signing keys");
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("Cache-Control") ?? "")?.[1] ?? 3600);
  const { keys } = (await r.json()) as { keys: Jwk[] };
  cachedKeys = { keys, until: now + maxAge * 1000 };
  return keys;
}

export type Caller = "admin" | "agent";

/**
 * Two ways in, both a bearer token: the owner's Firebase ID token, from the dashboard, and the
 * agent token. No cookie opens anything here, so there is no CSRF to defend against.
 */
export async function authenticate(request: Request, env: Env, keys = googleKeys): Promise<Caller> {
  const token = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) throw new HttpError(401, "missing bearer token");
  if (env.AGENT_TOKEN && env.AGENT_TOKEN.length >= 32 && (await sameText(token, env.AGENT_TOKEN))) return "agent";
  await verifyOwner(token, env, keys);
  return "admin";
}

/** Compares digests, so neither the content nor the length leaks through timing. */
async function sameText(a: string, b: string): Promise<boolean> {
  const digest = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return crypto.subtle.timingSafeEqual(await digest(a), await digest(b));
}

async function verifyOwner(token: string, env: Env, keys: typeof googleKeys): Promise<void> {
  const denied = new HttpError(401, "invalid token");
  const [h, p, s, extra] = token.split(".");
  if (!h || !p || !s || extra !== undefined) throw denied;

  let header: { alg?: string; kid?: string };
  let claims: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: { sign_in_provider?: string };
  };
  let signature: Uint8Array<ArrayBuffer>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64url(h)));
    claims = JSON.parse(new TextDecoder().decode(base64url(p)));
    signature = base64url(s);
  } catch {
    throw denied;
  }

  const now = Date.now();
  if (header.alg !== "RS256") throw denied;
  const jwk = (await keys(now)).find((k) => k.kid === header.kid);
  if (!jwk) throw denied;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  const signed = new TextEncoder().encode(`${h}.${p}`);
  if (!(await crypto.subtle.verify(algorithm, key, signature, signed))) throw denied;

  if (claims.aud !== env.FIREBASE_PROJECT) throw denied;
  if (claims.iss !== `https://securetoken.google.com/${env.FIREBASE_PROJECT}`) throw denied;
  if (!claims.sub || !claims.exp || claims.exp * 1000 <= now) throw denied;

  // Any Google account can get a valid token out of that Firebase project. Only one gets in.
  // `email_verified` is what blocks an unverified address that merely claims to be this one.
  const owner =
    !!env.ADMIN_EMAIL && // a secret that was never set must not match a token without an e-mail
    claims.email === env.ADMIN_EMAIL &&
    claims.email_verified === true &&
    claims.firebase?.sign_in_provider === "google.com";
  if (!owner) throw new HttpError(403, "this account has no access");
}

function base64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
