// Starts Next.js on HOST/PORT from the environment or .env (defaults 127.0.0.1:3400).
// Usage: node scripts/run.mjs dev|start
import { spawn } from "node:child_process";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env: rely on the real environment
}

const missing = ["PANEL_EMAIL", "PANEL_PASSWORD", "SESSION_SECRET"].filter((k) => !process.env[k]?.trim());
if (missing.length) console.warn(`\n[panel] Login will not work: ${missing.join(", ")} missing in .env\n`);
if (!process.env.DATABASE_URL?.trim() && process.env.CRO_MOCK !== "1")
  console.warn("[panel] DATABASE_URL missing in .env: Analytics, Weekly Readouts and Rules will show an error until it is set.\n");
if (process.env.PAPERCLIP_MOCK === "1") console.warn("[panel] PAPERCLIP_MOCK=1: Office, Team, Overview, Chat and Settings show example data, not Paperclip.\n");
if (process.env.BASE_PATH) console.warn(`[panel] BASE_PATH=${process.env.BASE_PATH}: open http://${process.env.HOST || "127.0.0.1"}:${process.env.PORT || "3400"}${process.env.BASE_PATH}/login\n`);

const mode = process.argv[2] === "dev" ? "dev" : "start";
const host = process.env.HOST || "127.0.0.1";
const port = process.env.PORT || "3400";
const next = "node_modules/next/dist/bin/next";

// Server-side "today" and day charts count New York days, whatever the VPS clock is set to.
spawn(process.execPath, [next, mode, "-H", host, "-p", port], { stdio: "inherit", env: { ...process.env, TZ: "America/New_York" } }).on(
  "exit",
  (code) => process.exit(code ?? 0),
);
