import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const production = process.env.NODE_ENV === "production";

/** A random key kept beside the local database, for development only. */
function localKey(): string {
  const file = path.join(process.cwd(), ".data", "encryption-key");
  try {
    return readFileSync(file, "utf8");
  } catch {
    const key = randomBytes(32).toString("base64");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, key, { mode: 0o600 });
    return key;
  }
}

function encryptionKey(): Buffer {
  const text =
    process.env.ENCRYPTION_KEY?.trim() || (!production && localKey());
  const key = Buffer.from(text || "", "base64");
  if (key.length !== 32)
    throw new Error("ENCRYPTION_KEY must be 32 bytes in base64.");
  return key;
}

/** Whether this server can store bank access and run the daily sync. */
export const canSync = () =>
  !production || Boolean(process.env.ENCRYPTION_KEY && process.env.CRON_SECRET);

/**
 * Encrypts a secret for the database. `owner` says whose it is and what for,
 * and must be the same to read it, so a copied value is useless elsewhere.
 */
export function seal(text: string, owner: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

export function unseal(sealed: string, owner: string): string {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1") throw new Error("Unknown encryption version.");
  const from = (s: string) => Buffer.from(s, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), from(iv), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(from(tag));
  return Buffer.concat([
    decipher.update(from(body)),
    decipher.final(),
  ]).toString("utf8");
}
