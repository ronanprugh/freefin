import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { categories, signupKeys, users } from "@/db/schema";
import { STARTER_CATEGORIES } from "@/lib/starter-categories";
import { OWNER_ID, sha256 } from "./credentials";
import { inTransaction, type Scope } from "./scope";
import { UserError } from "./transactions";

/** Without 0, 1, I, L, O and U, which are easy to misread. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const LENGTH = 20;

/** Only the person who runs the app can invite others. */
export const isAdmin = (q: Pick<Scope, "userId">) => q.userId === OWNER_ID;

export function adminOnly(q: Scope) {
  if (!isAdmin(q)) throw new UserError("Only the admin can do that.");
}

/** However it was typed or pasted. */
const fingerprint = (key: string) =>
  sha256(key.toUpperCase().replace(/[^A-Z0-9]/g, ""));

/** The key is returned once. Only its hash is stored. */
export async function createSignupKey(q: Scope, note: string) {
  adminOnly(q);
  const key = Array.from(
    { length: LENGTH },
    () => LETTERS[randomInt(LETTERS.length)],
  )
    .join("")
    .replace(/.{4}(?=.)/g, "$&-");
  await q.db.insert(signupKeys).values({
    id: randomUUID(),
    keyHash: fingerprint(key),
    note,
  });
  return key;
}

export async function loadSignupKeys(q: Scope) {
  adminOnly(q);
  return q.db
    .select({
      id: signupKeys.id,
      note: signupKeys.note,
      createdAt: signupKeys.createdAt,
      usedAt: signupKeys.usedAt,
      usedBy: users.username,
    })
    .from(signupKeys)
    .leftJoin(users, eq(users.id, signupKeys.usedBy))
    .orderBy(desc(signupKeys.createdAt));
}
export type SignupKeyView = Awaited<ReturnType<typeof loadSignupKeys>>[number];

/** Used keys stay, as a record of who joined with which. */
export async function cancelSignupKey(q: Scope, id: string) {
  adminOnly(q);
  const gone = await q.db
    .delete(signupKeys)
    .where(and(eq(signupKeys.id, id), isNull(signupKeys.usedAt)))
    .returning({ id: signupKeys.id });
  if (!gone.length) throw new UserError("That key was already used.");
}

export async function isKeyOpen(db: DB, key: string): Promise<boolean> {
  const [found] = await db
    .select({ id: signupKeys.id })
    .from(signupKeys)
    .where(
      and(eq(signupKeys.keyHash, fingerprint(key)), isNull(signupKeys.usedAt)),
    );
  return Boolean(found);
}

class Refused extends Error {}

/**
 * Uses up the key and creates the user together, or does neither. Two people
 * with one key wait for each other at the update, and the second finds it used.
 */
export async function createUser(
  db: DB,
  { key, username, hash }: { key: string; username: string; hash: string },
): Promise<{ userId: string } | "key" | "username"> {
  const userId = randomUUID();
  try {
    return await inTransaction({ db, userId }, async (tx) => {
      await tx.db
        .insert(users)
        .values({ id: userId, username, passwordHash: hash })
        .onConflictDoNothing();
      const [made] = await tx.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId));
      if (!made) throw new Refused("username");
      const used = await tx.db
        .update(signupKeys)
        .set({ usedAt: sql`now()`, usedBy: userId })
        .where(
          and(
            eq(signupKeys.keyHash, fingerprint(key)),
            isNull(signupKeys.usedAt),
          ),
        )
        .returning({ id: signupKeys.id });
      if (!used.length) throw new Refused("key");
      await tx.db
        .insert(categories)
        .values(STARTER_CATEGORIES.map((c) => ({ ...c, userId })));
      return { userId };
    });
  } catch (e) {
    if (e instanceof Refused) return e.message as "key" | "username";
    throw e;
  }
}
