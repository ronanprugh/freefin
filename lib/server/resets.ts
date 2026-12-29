import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, ne } from "drizzle-orm";
import type { DB } from "@/db";
import { passwordResets, sessions, users } from "@/db/schema";
import { OWNER_ID, sha256 } from "./credentials";
import { inTransaction, type Scope } from "./scope";
import { adminOnly } from "./signup";
import { UserError } from "./transactions";

const HOURS = 24;

/** Everyone who signed up with a key. */
export async function loadPeople(q: Scope) {
  adminOnly(q);
  return q.db
    .select({
      id: users.id,
      username: users.username,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(ne(users.id, OWNER_ID), isNotNull(users.passwordHash)))
    .orderBy(users.createdAt, users.username);
}
export type PersonView = Awaited<ReturnType<typeof loadPeople>>[number];

/**
 * The token is returned once, and only its hash is stored. A new one replaces
 * the last. The old password works until the new one is chosen.
 */
export async function createReset(q: Scope, userId: string) {
  adminOnly(q);
  if (!(await loadPeople(q)).some((p) => p.id === userId))
    throw new UserError("That person doesn't have an account here.");
  const token = randomBytes(32).toString("base64url");
  const row = {
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + HOURS * 3_600_000),
  };
  await q.db
    .insert(passwordResets)
    .values({ userId, ...row })
    .onConflictDoUpdate({ target: passwordResets.userId, set: row });
  return token;
}

const open = (token: string) =>
  and(
    eq(passwordResets.tokenHash, sha256(token)),
    gt(passwordResets.expiresAt, new Date()),
  );

export async function isResetOpen(db: DB, token: string): Promise<boolean> {
  const [found] = await db
    .select({ userId: passwordResets.userId })
    .from(passwordResets)
    .where(open(token));
  return Boolean(found);
}

/** Uses up the token, sets the password and signs out every device. */
export async function redeemReset(
  db: DB,
  token: string,
  passwordHash: string,
): Promise<string | null> {
  return inTransaction({ db, userId: "" }, async (tx) => {
    const [used] = await tx.db
      .delete(passwordResets)
      .where(open(token))
      .returning({ userId: passwordResets.userId });
    if (!used) return null;
    await tx.db
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, used.userId));
    await tx.db.delete(sessions).where(eq(sessions.userId, used.userId));
    return used.userId;
  });
}
