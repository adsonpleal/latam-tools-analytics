import { env } from "cloudflare:workers";
import { beforeAll, expect, it } from "vitest";
import { authenticate } from "../../src/worker/auth";

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
let mine: CryptoKeyPair;
let other: CryptoKeyPair;
let keys: () => Promise<(JsonWebKey & { kid: string })[]>;

beforeAll(async () => {
  mine = (await crypto.subtle.generateKey(RSA, true, ["sign", "verify"])) as CryptoKeyPair;
  other = (await crypto.subtle.generateKey(RSA, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", mine.publicKey)) as JsonWebKey;
  keys = async () => [{ ...jwk, kid: "k1" }];
});

const b64 = (data: string | ArrayBuffer) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

async function attempt(over: object = {}, { header = {}, key = mine, vars = {} } = {}) {
  const claims = {
    iss: "https://securetoken.google.com/issues-latam-tools",
    aud: "issues-latam-tools",
    sub: "uid",
    exp: Math.floor(Date.now() / 1000) + 3600,
    email: env.ADMIN_EMAIL,
    email_verified: true,
    firebase: { sign_in_provider: "google.com" },
    ...over,
  };
  const signed = `${b64(JSON.stringify({ alg: "RS256", kid: "k1", ...header }))}.${b64(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign(RSA.name, key.privateKey, new TextEncoder().encode(signed));
  const request = new Request("https://x/", { headers: { Authorization: `Bearer ${signed}.${b64(signature)}` } });
  return authenticate(request, { ...env, ...vars }, keys).catch((e: { status: number }) => e.status);
}

it("lets the owner in", async () => expect(await attempt()).toBe("admin"));
it("refuses any other Google account", async () => expect(await attempt({ email: "someone@gmail.com" })).toBe(403));
it("refuses everybody while ADMIN_EMAIL is not set", async () =>
  expect(await attempt({ email: undefined }, { vars: { ADMIN_EMAIL: undefined } })).toBe(403));
it("refuses the owner's address when unverified", async () => expect(await attempt({ email_verified: false })).toBe(403));
it("refuses another sign-in provider", async () =>
  expect(await attempt({ firebase: { sign_in_provider: "password" } })).toBe(403));
it("refuses an expired token", async () => expect(await attempt({ exp: 1 })).toBe(401));
it("refuses another Firebase project", async () => expect(await attempt({ aud: "other" })).toBe(401));
it("refuses another issuer", async () => expect(await attempt({ iss: "https://evil" })).toBe(401));
it("refuses a signature from another key", async () => expect(await attempt({}, { key: other })).toBe(401));
it("refuses alg none", async () => expect(await attempt({}, { header: { alg: "none" } })).toBe(401));
