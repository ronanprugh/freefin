import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { accounts, splits, transactions, undoLog, uploads } from "@/db/schema";
import { classify } from "@/lib/classify";
import {
  coverage,
  planImport,
  resolvePlan,
  rowKey,
  type ExistingTxn,
  type ImportPlan,
} from "@/lib/import/plan";
import { loadContext, openQuestion } from "@/lib/server/transactions";
import type { IncomingRow } from "@/lib/types";

async function loadExisting(db: DB, lock = false): Promise<ExistingTxn[]> {
  const query = db
    .select({ t: transactions, account: accounts.name })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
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
  db: DB,
  rows: IncomingRow[],
): Promise<ImportPreview> {
  const existing = await loadExisting(db);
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
  db: DB,
  input: {
    fileName: string;
    rows: IncomingRow[];
    digest: string;
    /** Possible changes the owner said are different transactions. */
    differentRows: number[];
    /** False when some rows couldn't be read, so absence proves nothing. */
    flagMissing: boolean;
  },
) {
  const { rows } = input;
  return db.transaction(async (tx) => {
    // One upload at a time, so two tabs can't add the same rows twice.
    await tx.execute(sql`select pg_advisory_xact_lock(7201)`);
    const existing = await loadExisting(tx, true);
    const first = planImport(existing, rows);
    if (digest(first) !== input.digest)
      throw new StalePreviewError("Transactions changed since the preview.");
    const byId = new Map(existing.map((t) => [t.id, t]));
    const covers = coverage(rows);
    const plan = resolvePlan(first, new Set(input.differentRows), (id) =>
      covers(byId.get(id)!),
    );

    const names = [...new Set(rows.map((r) => r.account))];
    if (names.length)
      await tx
        .insert(accounts)
        .values(names.map((name) => ({ id: crypto.randomUUID(), name })))
        .onConflictDoNothing();
    const accountIds = new Map(
      (await tx.select().from(accounts)).map((a) => [a.name, a.id]),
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
        await tx
          .select()
          .from(transactions)
          .where(inArray(transactions.id, touched))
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
      const guess = t.categorySource === "bank" || t.categorySource === "none";
      const sorted = guess ? classify(now, rules, categories) : {};
      const reviewReason =
        back || guess ? openQuestion({ ...t, ...sorted }) : t.reviewReason;
      await tx
        .update(transactions)
        .set({ ...now, ...sorted, reviewReason })
        .where(eq(transactions.id, m.id));
    }

    const oldSplits = plan.changed.length
      ? await tx
          .select()
          .from(splits)
          .where(
            inArray(
              splits.transactionId,
              plan.changed.map((m) => m.id),
            ),
          )
      : [];
    for (const m of plan.changed) {
      const t = stored.get(m.id)!;
      const now = facts(rows[m.row]);
      now.externalId ??= t.externalId;
      const sorted = classify(now, rules, categories);
      await tx.delete(splits).where(eq(splits.transactionId, m.id));
      await tx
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
        .where(eq(transactions.id, m.id));
    }

    const added = plan.added.map((i) => {
      const f = facts(rows[i]);
      return {
        id: crypto.randomUUID(),
        ...f,
        ...classify(f, rules, categories),
      };
    });
    for (let i = 0; i < added.length; i += 500)
      await tx.insert(transactions).values(added.slice(i, i + 500));

    const missing = input.flagMissing ? plan.missing : [];
    if (missing.length)
      await tx
        .update(transactions)
        .set({ reviewReason: "missing" })
        .where(inArray(transactions.id, missing));

    // Undoing past an upload could restore a state that no longer fits.
    await tx.delete(undoLog);
    const result = {
      added: plan.added.length,
      changed: plan.changed.length,
      unchanged: plan.same.length,
      missing: missing.length,
    };
    await tx.insert(uploads).values({
      id: crypto.randomUUID(),
      fileName: input.fileName,
      ...result,
    });
    return result;
  });
}
