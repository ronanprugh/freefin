import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { count, desc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { apiKeys } from "@/db/schema";
import { sha256 } from "./credentials";
import { mine, type Scope } from "./scope";
import { UserError } from "./transactions";

const MOST = 20;
export type ApiAccess = "read" | "change";

/** The key is returned once. Only its hash is stored. */
export async function createApiKey(q: Scope, name: string, access: ApiAccess) {
  const [{ n }] = await q.db
    .select({ n: count() })
    .from(apiKeys)
    .where(mine(q, apiKeys));
  if (n >= MOST) throw new UserError("Remove a key you no longer use first.");
  const key = `ff_${randomBytes(32).toString("base64url")}`;
  await q.db.insert(apiKeys).values({
    id: randomUUID(),
    userId: q.userId,
    keyHash: sha256(key),
    name,
    access,
  });
  return key;
}

export async function loadApiKeys(q: Scope) {
  return q.db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      access: apiKeys.access,
      createdAt: apiKeys.createdAt,
      usedAt: apiKeys.usedAt,
    })
    .from(apiKeys)
    .where(mine(q, apiKeys))
    .orderBy(desc(apiKeys.createdAt));
}
export type ApiKeyView = Awaited<ReturnType<typeof loadApiKeys>>[number];

export async function removeApiKey(q: Scope, id: string) {
  await q.db.delete(apiKeys).where(mine(q, apiKeys, eq(apiKeys.id, id)));
}

/** Whose key a request carries, and what it may do. */
export async function readApiKey(
  db: DB,
  authorization: string | null,
): Promise<{ userId: string; access: ApiAccess } | null> {
  const key = /^Bearer (ff_[\w-]{43})$/i.exec(authorization?.trim() ?? "")?.[1];
  if (!key) return null;
  const [found] = await db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, sha256(key)));
  if (!found) return null;
  // Once a minute is enough to show when a key was last used.
  if (!found.usedAt || Date.now() - found.usedAt.getTime() > 60_000)
    await db
      .update(apiKeys)
      .set({ usedAt: new Date() })
      .where(eq(apiKeys.id, found.id));
  return { userId: found.userId, access: found.access };
}
