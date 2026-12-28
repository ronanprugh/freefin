import "server-only";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { users } from "@/db/schema";
import { TEMPORARY } from "@/lib/password";

/** The first user, created by the migrations. APP_PASSWORD_HASH is theirs. */
export const OWNER_ID = "owner";

export type Credential = {
  userId: string;
  /** Null until the user chooses one. Sign-in then needs only the password. */
  username: string | null;
  hash: string;
  /** Good only for choosing a new password. */
  temporary: boolean;
  /** Changes with the password, so older sessions stop working. */
  version: string;
};

export const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const configuredPassword = () => process.env.APP_PASSWORD_HASH?.trim();

/**
 * How a user signs in. For the owner, a new APP_PASSWORD_HASH wins over what is
 * stored, which is how a forgotten username or password is recovered.
 */
function credentialOf(
  user: typeof users.$inferSelect,
  configured: string | undefined,
): Credential | null {
  if (
    user.id === OWNER_ID &&
    configured &&
    user.replaces !== sha256(configured)
  ) {
    const temporary = configured.startsWith(TEMPORARY);
    return {
      userId: user.id,
      username: null,
      hash: temporary ? configured.slice(TEMPORARY.length) : configured,
      temporary,
      version: sha256(configured),
    };
  }
  if (!user.passwordHash) return null;
  return {
    userId: user.id,
    username: user.username,
    hash: user.passwordHash,
    temporary: false,
    version: sha256(user.passwordHash),
  };
}

export async function credentialById(
  db: DB,
  userId: string,
  configured = configuredPassword(),
): Promise<Credential | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  return user ? credentialOf(user, configured) : null;
}

/** Finds who is signing in. Until the owner has a username, it's the owner. */
export async function credentialByUsername(
  db: DB,
  typed: string,
  configured = configuredPassword(),
): Promise<Credential | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${typed.trim().toLowerCase()}`);
  if (user) return credentialOf(user, configured);
  const owner = await credentialById(db, OWNER_ID, configured);
  return owner?.username === null ? owner : null;
}

/** A username is still missing, or the password was only temporary. */
export const needsSetup = (c: Credential) => c.temporary || c.username === null;

/** False when someone else already has the username. */
export async function saveCredential(
  db: DB,
  userId: string,
  username: string,
  passwordHash: string,
  configured = configuredPassword(),
): Promise<boolean> {
  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = ${username.toLowerCase()}`);
  if (taken && taken.id !== userId) return false;
  await db
    .update(users)
    .set({
      username,
      passwordHash,
      ...(userId === OWNER_ID && {
        replaces: configured ? sha256(configured) : null,
      }),
    })
    .where(eq(users.id, userId));
  return true;
}
