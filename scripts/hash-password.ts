/** Prints the value for APP_PASSWORD_HASH. The password is never displayed. */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { hashPassword } from "../lib/password";

// Prompts go to stderr so that stdout holds only the result, ready to pipe.
const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
const rl = createInterface({
  input: process.stdin,
  output: silent,
  terminal: Boolean(process.stdin.isTTY),
});
const lines = rl[Symbol.asyncIterator]();

async function ask(label: string): Promise<string> {
  process.stderr.write(label);
  const { value, done } = await lines.next();
  process.stderr.write("\n");
  if (done) throw new Error("Cancelled. Nothing was created.");
  return value;
}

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
