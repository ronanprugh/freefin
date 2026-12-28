import "server-only";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import { ownerPassword } from "@/db/schema";
import { TEMPORARY } from "@/lib/password";

export type Credential = {
  hash: string;
  /** Good only for choosing a new password. */
  temporary: boolean;
  /** Changes with the password, so older sessions stop working. */
  version: string;
};

export const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const ROW = "owner";

/**
 * The password chosen in the app, or the one in APP_PASSWORD_HASH. Setting a
 * new APP_PASSWORD_HASH wins, which is how a forgotten password is recovered.
 */
export async function currentCredential(
  db: DB,
  configured = process.env.APP_PASSWORD_HASH?.trim(),
): Promise<Credential | null> {
  if (!configured) return null;
  const [chosen] = await db
    .select()
    .from(ownerPassword)
    .where(eq(ownerPassword.id, ROW));
  if (chosen?.replaces === sha256(configured))
    return {
      hash: chosen.hash,
      temporary: false,
      version: sha256(chosen.hash),
    };
  const temporary = configured.startsWith(TEMPORARY);
  return {
    hash: temporary ? configured.slice(TEMPORARY.length) : configured,
    temporary,
    version: sha256(configured),
  };
}

export async function saveChosenPassword(
  db: DB,
  hash: string,
  configured = process.env.APP_PASSWORD_HASH?.trim() ?? "",
): Promise<void> {
  const values = { hash, replaces: sha256(configured), updatedAt: new Date() };
  await db
    .insert(ownerPassword)
    .values({ id: ROW, ...values })
    .onConflictDoUpdate({ target: ownerPassword.id, set: values });
}
