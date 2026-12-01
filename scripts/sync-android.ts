/**
 * Syncs `CAPACITOR_SERVER_URL` (from `.env.local` or environment) into
 * `mobile-shell/server-config.js` and runs `npx cap sync android`.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

const rawServerUrl = process.env.CAPACITOR_SERVER_URL?.trim();
const serverUrl =
  rawServerUrl && rawServerUrl.length > 0
    ? rawServerUrl.replace(/\/+$/, "")
    : "http://10.0.2.2:3000";

const serverConfigPath = path.join(
  process.cwd(),
  "mobile-shell",
  "server-config.js",
);
writeFileSync(
  serverConfigPath,
  `window.__KESTREL_SERVER_URL__ = ${JSON.stringify(serverUrl)};\n`,
  "utf8",
);

console.log(`Syncing Capacitor Android shell -> server.url = ${serverUrl}`);
execFileSync("npx", ["cap", "sync", "android"], {
  stdio: "inherit",
  env: { ...process.env, CAPACITOR_SERVER_URL: serverUrl },
});
