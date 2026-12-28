import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  length: number,
  options: ScryptOptions,
) => Promise<Buffer>;

/** Marks a hash that only lets the owner choose a new password. */
export const TEMPORARY = "temporary:";

const N = 32768;
const R = 8;
const P = 1;
const maxmem = 64 * 1024 * 1024;

/** Parts are joined with ":" because "$" is expanded inside .env files. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64, { N, r: R, p: P, maxmem });
  return ["scrypt", N, R, P, salt.toString("hex"), key.toString("hex")].join(
    ":",
  );
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, key, ...rest] = stored.trim().split(":");
  if (scheme !== "scrypt" || !salt || !key || rest.length) return false;
  const expected = Buffer.from(key, "hex");
  if (expected.length !== 64) return false;
  const actual = await scrypt(password, Buffer.from(salt, "hex"), 64, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem,
  });
  return timingSafeEqual(actual, expected);
}
