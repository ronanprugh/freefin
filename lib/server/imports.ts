import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { accounts, splits, transactions, undoLog, uploads } from "@/db/schema";
import { classify } from "@/lib/classify";
import { findAccount } from "@/lib/import/accounts";
import {
  coverage,
  ignoreRewording,
  planImport,
  resolvePlan,
  rowKey,
  type ExistingTxn,
  type ImportPlan,
} from "@/lib/import/plan";
import { inTransaction, mine, type Scope } from "@/lib/server/scope";
import {
  loadContext,
  openQuestion,
  refreshGuesses,
  UserError,
} from "@/lib/server/transactions";
import { GUESSES, type AccountKind, type IncomingRow } from "@/lib/types";

/** Uploads and bank syncs never see each other's transactions. */
async function loadExisting(
  q: Scope,
  synced: boolean,
  lock = false,
): Promise<ExistingTxn[]> {
  const query = q.db
    .select({ t: transactions, account: accounts.name })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      mine(
        q,
        transactions,
        synced ? isNotNull(accounts.bank) : isNull(accounts.bank),
      ),
    )
    .orderBy(transactions.id);
  const rows = await (lock ? query.for("update", { of: transactions }) : query);
  return rows.map(({ t, account }) => ({
    id: t.id,
    account,
    externalId: t.externalId,
    date: t.date,
    amountCents: t.amountCents,
    description: t.description,
    merchant: t.merchant,
    merchantKey: t.merchantKey,
    bankCategory: t.bankCategory,
    status: t.status,
    missing: t.reviewReason === "missing",
  }));
}

/** Finds the account each uploaded row means, by its name or nickname. */
async function matchAccounts(
  q: Scope,
  rows: IncomingRow[],
): Promise<IncomingRow[]> {
  const list = (
    await q.db.select().from(accounts).where(mine(q, accounts))
  ).map((a) => ({ ...a, synced: a.bank !== null }));
  const names = new Map(
    [...new Set(rows.map((r) => r.account))].map((name) => {
      const found = findAccount(list, name);
      if (found?.synced)
        throw new UserError(
          `${name} syncs through Plaid, so a file can't add to it.`,
        );
      return [name, found?.name ?? name];
    }),
  );
  return rows.map((r) => ({ ...r, account: names.get(r.account)! }));
}

/** Changes whenever the outcome of the upload would. */
const digest = (plan: ImportPlan) =>
  createHash("sha256").update(JSON.stringify(plan)).digest("hex");

export interface PreviewPair {
  row: number;
  before: { date: string; amountCents: number; label: string; account: string };
}

export interface ImportPreview {
  digest: string;
  added: number;
  unchanged: number;
  changed: PreviewPair[];
  possible: PreviewPair[];
  missing: { id: string; date: string; amountCents: number; label: string }[];
}

export async function previewImport(
  q: Scope,
  uploaded: IncomingRow[],
): Promise<ImportPreview> {
  const rows = await matchAccounts(q, uploaded);
  const existing = await loadExisting(q, false);
  const plan = planImport(existing, rows);
  const byId = new Map(existing.map((t) => [t.id, t]));
  const describe = (id: string) => {
    const t = byId.get(id)!;
    return {
      date: t.date,
      amountCents: t.amountCents,
      label: t.merchant || t.description,
      account: t.account,
    };
  };
  const pairs = (list: ImportPlan["changed"]) =>
    list.map((m) => ({ row: m.row, before: describe(m.id) }));
  return {
    digest: digest(plan),
    added: plan.added.length,
    unchanged: plan.same.length,
    changed: pairs(plan.changed),
    possible: pairs(plan.possible),
    missing: plan.missing.map((id) => ({ id, ...describe(id) })),
  };
}

export class StalePreviewError extends Error {}

export async function commitImport(
  q: Scope,
  input: {
    fileName: string;
    rows: IncomingRow[];
    /** From the preview. Null for a bank sync, which nobody previews. */
    digest: string | null;
    /** Possible changes the owner said are different transactions. */
    differentRows: number[];
    /** False when some rows couldn't be read, so absence proves nothing. */
    flagMissing: boolean;
  },
) {
  return inTransaction(q, async (tx) => {
    // One upload at a time, so two tabs can't add the same rows twice.
    await tx.db.execute(
      sql`select pg_advisory_xact_lock(7201, hashtext(${tx.userId}))`,
    );
    const sync = input.digest === null;
    const rows = sync ? input.rows : await matchAccounts(tx, input.rows);
    const existing = await loadExisting(tx, sync, true);
    const first = planImport(existing, rows);
    if (input.digest !== null && digest(first) !== input.digest)
      throw new StalePreviewError("Transactions changed since the preview.");
    const byId = new Map(existing.map((t) => [t.id, t]));
    const covers = coverage(rows);
    const plan = sync
      ? ignoreRewording(first, (m) => {
          const [old, now] = [byId.get(m.id)!, rows[m.row]];
          return (
            old.amountCents === now.amountCents && old.account === now.account
          );
        })
      : resolvePlan(first, new Set(input.differentRows), (id) =>
          covers(byId.get(id)!),
        );

    const names = [...new Set(rows.map((r) => r.account))];
    // Only for accounts that are new here; the owner can change it in Settings.
    const trades = new Set(
      rows
        .filter((r) => /^(buy|sell|dividend)$/i.test(r.bankCategory ?? ""))
        .map((r) => r.account),
    );
    const kindOf = (name: string): AccountKind =>
      trades.has(name) ? "investment" : "bank";
    if (names.length)
      await tx.db
        .insert(accounts)
        .values(
          names.map((name) => ({
            id: crypto.randomUUID(),
            userId: tx.userId,
            name,
            kind: kindOf(name),
          })),
        )
        .onConflictDoNothing();
    const accountIds = new Map(
      (await tx.db.select().from(accounts).where(mine(tx, accounts))).map(
        (a) => [a.name, a.id],
      ),
    );
    const { rules, categories } = await loadContext(tx);

    const facts = (r: IncomingRow) => ({
      accountId: accountIds.get(r.account)!,
      externalId: r.externalId,
      date: r.date,
      amountCents: r.amountCents,
      description: r.description,
      merchant: r.merchant,
      merchantKey: rowKey(r),
      bankCategory: r.bankCategory,
      status: r.status,
    });

    const touched = [...plan.same, ...plan.changed].map((m) => m.id);
    const stored = new Map(
      (
        await tx.db
          .select()
          .from(transactions)
          .where(mine(tx, transactions, inArray(transactions.id, touched)))
      ).map((t) => [t.id, t]),
    );

    for (const m of plan.same) {
      const old = byId.get(m.id)!;
      const now = facts(rows[m.row]);
      // A file without IDs must not erase one we already have.
      now.externalId ??= old.externalId;
      const t = stored.get(m.id)!;
      const differs = (Object.keys(now) as (keyof typeof now)[]).some(
        (k) => now[k] !== t[k],
      );
      const back = t.reviewReason === "missing";
      if (!differs && !back) continue;
      // Only automatic guesses may be redone when the bank's details move.
      const guess = GUESSES.includes(t.categorySource);
      const sorted = guess ? classify(now, rules, categories) : {};
      const reviewReason =
        back || guess ? openQuestion({ ...t, ...sorted }) : t.reviewReason;
      await tx.db
        .update(transactions)
        .set({ ...now, ...sorted, reviewReason })
        .where(mine(tx, transactions, eq(transactions.id, m.id)));
    }

    const oldSplits = plan.changed.length
      ? await tx.db
          .select()
          .from(splits)
          .where(
            mine(
              tx,
              splits,
              inArray(
                splits.transactionId,
                plan.changed.map((m) => m.id),
              ),
            ),
          )
      : [];
    for (const m of plan.changed) {
      const t = stored.get(m.id)!;
      const now = facts(rows[m.row]);
      now.externalId ??= t.externalId;
      const sorted = classify(now, rules, categories);
      await tx.db
        .delete(splits)
        .where(mine(tx, splits, eq(splits.transactionId, m.id)));
      await tx.db
        .update(transactions)
        .set({
          ...now,
          ...sorted,
          reviewReason: "changed",
          previous: {
            account: byId.get(m.id)!.account,
            date: t.date,
            amountCents: t.amountCents,
            label: t.merchant || t.description,
            categoryId: t.categoryId,
            categorySource: t.categorySource,
            splits: oldSplits
              .filter((s) => s.transactionId === m.id)
              .map(({ categoryId, amountCents }) => ({
                categoryId,
                amountCents,
              })),
          },
        })
        .where(mine(tx, transactions, eq(transactions.id, m.id)));
    }

    const added = plan.added.map((i) => {
      const f = facts(rows[i]);
      return {
        id: crypto.randomUUID(),
        userId: tx.userId,
        ...f,
        ...classify(f, rules, categories),
      };
    });
    for (let i = 0; i < added.length; i += 500)
      await tx.db.insert(transactions).values(added.slice(i, i + 500));

    // A bank sync repeats daily, so it asks once, and only about transactions
    // that the bank gave an ID.
    const missing = !input.flagMissing
      ? []
      : plan.missing.filter((id) => {
          const t = byId.get(id)!;
          return !sync || (t.externalId && !t.missing);
        });
    if (missing.length)
      await tx.db
        .update(transactions)
        .set({ reviewReason: "missing" })
        .where(mine(tx, transactions, inArray(transactions.id, missing)));

    await refreshGuesses(tx);

    if (sync && !plan.added.length && !plan.changed.length && !missing.length)
      return {
        added: 0,
        changed: 0,
        unchanged: plan.same.length,
        missing: 0,
      };

    // Undoing past an upload could restore a state that no longer fits.
    await tx.db.delete(undoLog).where(mine(tx, undoLog));
    const result = {
      added: plan.added.length,
      changed: plan.changed.length,
      unchanged: plan.same.length,
      missing: missing.length,
    };
    await tx.db.insert(uploads).values({
      id: crypto.randomUUID(),
      userId: tx.userId,
      fileName: input.fileName,
      ...result,
    });
    return result;
  });
}
