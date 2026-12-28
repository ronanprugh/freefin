/**
 * Creates the two secrets that bank sync needs and stores them in Vercel
 * without showing them. Existing ones are left alone, because a new encryption
 * key would make linked banks unreadable.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const vercel = (args: string[], input?: string) => {
  const r = spawnSync("vercel", args, { input, encoding: "utf8" });
  if (r.status !== 0)
    throw new Error(
      `vercel ${args.slice(0, 3).join(" ")} failed.\n${r.stderr}`,
    );
  return r.stdout + r.stderr;
};

const existing = vercel(["env", "ls", "production"]);
let created = false;
for (const [name, encoding] of [
  ["ENCRYPTION_KEY", "base64"],
  ["CRON_SECRET", "hex"],
] as const) {
  if (new RegExp(`\\b${name}\\b`).test(existing)) {
    console.log(`${name} is already set.`);
    continue;
  }
  vercel(
    ["env", "add", name, "production"],
    randomBytes(32).toString(encoding),
  );
  console.log(`${name} created.`);
  created = true;
}
if (created) {
  console.log("Deploying so the app can use them...");
  vercel(["deploy", "--prod", "--yes"]);
}
console.log("Bank sync is ready.");
