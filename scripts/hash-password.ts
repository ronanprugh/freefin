/** Prints the value for APP_PASSWORD_HASH. The password is never displayed. */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { hashPassword } from "../lib/password";

const silent = new Writable({ write: (_c, _e, done) => done() });
const rl = createInterface({
  input: process.stdin,
  output: silent,
  terminal: process.stdin.isTTY,
});
const ask = (label: string) =>
  new Promise<string>((resolve) => {
    process.stderr.write(label);
    rl.question("", (answer) => {
      process.stderr.write("\n");
      resolve(answer);
    });
  });

async function main() {
  const password = await ask("New password (at least 12 characters): ");
  if (password.length < 12) throw new Error("Use at least 12 characters.");
  if ((await ask("Same password again: ")) !== password)
    throw new Error("Those didn't match. Nothing was created.");
  process.stdout.write(`${await hashPassword(password)}\n`);
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
