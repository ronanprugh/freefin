/**
 * Prints the value for APP_PASSWORD_HASH. The password is never displayed.
 * With --temporary it may be short, and only opens the change-password page.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { hashPassword, TEMPORARY } from "../lib/password";
import { MIN_PASSWORD } from "../lib/password-rules";

const temporary = process.argv.includes("--temporary");
const least = temporary ? 8 : MIN_PASSWORD;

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
  const password = await ask(
    `${temporary ? "Temporary" : "New"} password (at least ${least} characters): `,
  );
  if (password.length < least)
    throw new Error(`Use at least ${least} characters.`);
  if ((await ask("Same password again: ")) !== password)
    throw new Error("Those didn't match. Nothing was created.");
  process.stdout.write(
    `${temporary ? TEMPORARY : ""}${await hashPassword(password)}\n`,
  );
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
