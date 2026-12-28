import "server-only";
import { and, eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DB } from "@/db";

/** A database connection together with the user it is working for. */
export interface Scope {
  db: DB;
  userId: string;
}

/** Every read, change and delete of someone's data goes through this filter. */
export const mine = (
  q: Scope,
  table: { userId: AnyPgColumn },
  ...more: (SQL | undefined)[]
) => and(eq(table.userId, q.userId), ...more);

export const inTransaction = <T>(
  q: Scope,
  work: (tx: Scope) => Promise<T>,
): Promise<T> =>
  q.db.transaction((db) => work({ db: db as unknown as DB, userId: q.userId }));
