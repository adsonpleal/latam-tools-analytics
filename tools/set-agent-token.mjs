// Mints the agent token and puts it in the two places that need it: the Worker's secret and a
// file in this user's home. It is never printed, so it does not end up in a transcript.
// Run it again to rotate: the old token stops working at once.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const token = randomBytes(32).toString("base64url");
const put = spawnSync("pnpm", ["exec", "wrangler", "secret", "put", "AGENT_TOKEN"], {
  input: token,
  stdio: ["pipe", "inherit", "inherit"],
  shell: process.platform === "win32", // pnpm is a .cmd there
});
if (put.status !== 0) {
  console.error("The secret was not saved, so the local file was left as it was.");
  process.exit(1);
}
const dir = join(homedir(), ".claude", "latam-analytics");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "token"), `${token}\n`, { mode: 0o600 });
console.log(`Agent token saved in ${join(dir, "token")}`);
