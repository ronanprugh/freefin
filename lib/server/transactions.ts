import "server-only";
import { and, asc, desc, eq, inArray, max, min, ne } from "drizzle-orm";
import type { DB } from "@/db";
import {
  categories,
  merchantNames,
  rules,
  splits,
  transactions,
  undoLog,
} from "@/db/schema";
import { classify, ruleMatches } from "@/lib/classify";
import {
  PERSONAL_PAYMENTS,
  UNCATEGORIZED,
  type ClassificationSnapshot,
  type ReviewReason,
  type RuleConditions,
  type SplitPart,
  type UndoPayload,
} from "@/lib/types";

type Row = typeof transactions.$inferSelect;

/** An error whose message is written for the owner. */
export class UserError extends Error {}

export async function loadContext(db: DB) {
  return {
    rules: await db.select().from(rules).orderBy(asc(rules.priority)),
    categories: await db
      .select()
      .from(categories)
      .orderBy(asc(categories.sort)),
  };
}

/** Waiting for the owner's own answer; nothing automatic may give it. */
const awaitingAnswer = (t: Row) => t.categorySource === "personal";

/** Why a transaction still needs a look, leaving "missing" aside. */
export function openQuestion(
  t: Pick<Row, "previous" | "categorySource">,
): ReviewReason | null {
  if (t.previous) return "changed";
  if (t.categorySource === "personal") return "personal_payment";
  return t.categorySource === "none" ? "uncategorized" : null;
}

async function snapshot(
  db: DB,
  rows: Row[],
): Promise<ClassificationSnapshot[]> {
  if (!rows.length) return [];
  const parts = await db
    .select()
    .from(splits)
    .where(
      inArray(
        splits.transactionId,
        rows.map((r) => r.id),
      ),
    );
  const byTxn = Map.groupBy(parts, (p) => p.transactionId);
  return rows.map((r) => ({
    id: r.id,
    categoryId: r.categoryId,
    categorySource: r.categorySource,
    ruleId: r.ruleId,
    reviewReason: r.reviewReason,
    previous: r.previous,
    note: r.note,
    splits: (byTxn.get(r.id) ?? []).map(({ categoryId, amountCents }) => ({
      categoryId,
      amountCents,
    })),
  }));
}

async function record(db: DB, label: string, payload: UndoPayload) {
  await db.insert(undoLog).values({ label, payload });
}

const byIds = (db: DB, ids: string[]) =>
  db.select().from(transactions).where(inArray(transactions.id, ids));

async function one(db: DB, id: string): Promise<Row> {
  const [t] = await byIds(db, [id]);
  if (!t) throw new UserError("That transaction no longer exists.");
  return t;
}

async function writeManual(db: DB, ids: string[], categoryId: string) {
  await db.delete(splits).where(inArray(splits.transactionId, ids));
  await db
    .update(transactions)
    .set({
      categoryId,
      categorySource: "manual",
      ruleId: null,
      reviewReason: null,
      previous: null,
    })
    .where(inArray(transactions.id, ids));
}

/**
 * Sets a category by hand. With several selected, unanswered personal payments
 * are left alone, because each one needs its own answer.
 */
export async function setCategory(
  db: DB,
  ids: string[],
  categoryId: string,
  /** The one transaction the owner is answering for, when there is one. */
  answering: string | null = ids.length === 1 ? ids[0] : null,
) {
  return db.transaction(async (tx) => {
    const all = await byIds(tx, ids);
    const rows = all.filter((t) => t.id === answering || !awaitingAnswer(t));
    if (rows.length) {
      await record(
        tx,
        rows.length > 1 ? `${rows.length} category changes` : "Category change",
        { transactions: await snapshot(tx, rows) },
      );
      await writeManual(
        tx,
        rows.map((r) => r.id),
        categoryId,
      );
    }
    return { updated: rows.length, skipped: all.length - rows.length };
  });
}

export async function setCategoryForMerchant(
  db: DB,
  id: string,
  categoryId: string,
) {
  const t = await one(db, id);
  const rows = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.merchantKey, t.merchantKey));
  return setCategory(
    db,
    rows.map((r) => r.id),
    categoryId,
    id,
  );
}

export async function saveSplits(db: DB, id: string, parts: SplitPart[]) {
  await db.transaction(async (tx) => {
    const t = await one(tx, id);
    if (parts.length < 2)
      throw new UserError("A split needs two or more parts.");
    if (
      parts.some((p) => Math.sign(p.amountCents) !== Math.sign(t.amountCents))
    )
      throw new UserError("Every part needs an amount above zero.");
    if (parts.reduce((n, p) => n + p.amountCents, 0) !== t.amountCents)
      throw new UserError("The parts must add up to the full amount.");
    await record(tx, "Split", { transactions: await snapshot(tx, [t]) });
    await writeManual(tx, [id], parts[0].categoryId);
    await tx.insert(splits).values(
      parts.map((p) => ({
        ...p,
        id: crypto.randomUUID(),
        transactionId: id,
      })),
    );
  });
}

export async function saveNote(db: DB, id: string, note: string) {
  await db.transaction(async (tx) => {
    const t = await one(tx, id);
    await record(tx, "Note", { transactions: await snapshot(tx, [t]) });
    await tx
      .update(transactions)
      .set({ note: note.trim() || null })
      .where(eq(transactions.id, id));
  });
}

export async function renameMerchant(db: DB, id: string, name: string) {
  await db.transaction(async (tx) => {
    const { merchantKey } = await one(tx, id);
    const [before] = await tx
      .select()
      .from(merchantNames)
      .where(eq(merchantNames.merchantKey, merchantKey));
    await record(tx, "Merchant name", {
      transactions: [],
      merchantName: { merchantKey, name: before?.name ?? null },
    });
    await writeName(tx, merchantKey, name.trim() || null);
  });
}

async function writeName(db: DB, merchantKey: string, name: string | null) {
  if (name === null)
    await db
      .delete(merchantNames)
      .where(eq(merchantNames.merchantKey, merchantKey));
  else
    await db
      .insert(merchantNames)
      .values({ merchantKey, name })
      .onConflictDoUpdate({ target: merchantNames.merchantKey, set: { name } });
}

/** Keeps a reviewed transaction as it is, making the choice the owner's. */
export async function acceptReview(db: DB, id: string) {
  await db.transaction(async (tx) => {
    const t = await one(tx, id);
    await record(tx, "Review", { transactions: await snapshot(tx, [t]) });
    // Keeping a missing transaction says nothing about its category.
    const rejudge = t.reviewReason === "missing";
    const next = rejudge
      ? { reviewReason: openQuestion(t) }
      : {
          categorySource: "manual" as const,
          ruleId: null,
          reviewReason: null,
          previous: null,
        };
    await tx.update(transactions).set(next).where(eq(transactions.id, id));
  });
}

export async function restorePrevious(db: DB, id: string) {
  await db.transaction(async (tx) => {
    const t = await one(tx, id);
    const old = t.previous;
    if (!old) throw new UserError("There's no earlier category to restore.");
    const known = new Set(
      (await tx.select({ id: categories.id }).from(categories)).map(
        (c) => c.id,
      ),
    );
    if (!known.has(old.categoryId))
      throw new UserError("That category has since been removed.");
    await record(tx, "Restored category", {
      transactions: await snapshot(tx, [t]),
    });
    await writeManual(tx, [id], old.categoryId);
    // A split only still fits if the total is the same.
    if (
      old.splits.length &&
      old.amountCents === t.amountCents &&
      old.splits.every((s) => known.has(s.categoryId))
    )
      await tx.insert(splits).values(
        old.splits.map((s) => ({
          ...s,
          id: crypto.randomUUID(),
          transactionId: id,
        })),
      );
  });
}

/** Only for transactions a later upload no longer contained. */
export async function deleteMissing(db: DB, id: string) {
  const gone = await db
    .delete(transactions)
    .where(
      and(eq(transactions.id, id), eq(transactions.reviewReason, "missing")),
    )
    .returning({ id: transactions.id });
  if (!gone.length)
    throw new UserError("Only missing transactions can be deleted.");
}

// Rules

/** Re-sorts everything the owner hasn't set or been asked about. */
async function resort(db: DB): Promise<{ row: Row; next: Partial<Row> }[]> {
  const context = await loadContext(db);
  const rows = await db
    .select()
    .from(transactions)
    .where(inArray(transactions.categorySource, ["rule", "bank", "none"]));
  return rows.flatMap((row) => {
    const next = classify(row, context.rules, context.categories);
    // Changed and missing items stay in Review until the owner looks.
    if (row.reviewReason === "changed" || row.reviewReason === "missing")
      next.reviewReason = row.reviewReason;
    const same =
      next.categoryId === row.categoryId &&
      next.categorySource === row.categorySource &&
      next.ruleId === row.ruleId &&
      next.reviewReason === row.reviewReason;
    return same ? [] : [{ row, next }];
  });
}

/** Rule edits re-sort widely, so older undo steps would no longer fit. */
async function applyRuleEdit(db: DB) {
  await db.delete(undoLog);
  return applyRules(db);
}

async function applyRules(db: DB): Promise<Row[]> {
  const changes = await resort(db);
  const groups = Map.groupBy(changes, (c) => JSON.stringify(c.next));
  for (const group of groups.values())
    await db
      .update(transactions)
      .set(group[0].next)
      .where(
        inArray(
          transactions.id,
          group.map((c) => c.row.id),
        ),
      );
  return changes.map((c) => c.row);
}

export async function previewRule(db: DB, conditions: RuleConditions) {
  const rows = (
    await db.select().from(transactions).orderBy(desc(transactions.date))
  ).filter((t) => ruleMatches(conditions, t));
  const free = rows.filter(
    (t) => t.categorySource !== "manual" && !awaitingAnswer(t),
  );
  return {
    matches: free.length,
    manual: rows.filter((t) => t.categorySource === "manual").length,
    personal: rows.filter(awaitingAnswer).length,
    examples: free.slice(0, 5).map((t) => ({
      id: t.id,
      date: t.date,
      label: t.merchant || t.description,
      amountCents: t.amountCents,
    })),
  };
}

export async function saveRule(
  db: DB,
  input: { id?: string; conditions: RuleConditions; categoryId: string },
) {
  return db.transaction(async (tx) => {
    const { id, conditions, categoryId } = input;
    if (id) {
      await tx
        .update(rules)
        .set({ conditions, categoryId })
        .where(eq(rules.id, id));
      return { updated: (await applyRuleEdit(tx)).length };
    }
    // The newest rule goes first: it is the owner's latest correction.
    const [top] = await tx.select({ p: min(rules.priority) }).from(rules);
    const createdRuleId = crypto.randomUUID();
    await tx.insert(rules).values({
      id: createdRuleId,
      priority: (top.p ?? 0) - 1,
      conditions,
      categoryId,
    });
    const before = await applyRules(tx);
    await record(tx, "New rule", {
      transactions: await snapshot(tx, before),
      createdRuleId,
    });
    return { updated: before.length };
  });
}

export async function setRuleEnabled(db: DB, id: string, enabled: boolean) {
  await db.transaction(async (tx) => {
    await tx.update(rules).set({ enabled }).where(eq(rules.id, id));
    await applyRuleEdit(tx);
  });
}

export async function deleteRule(db: DB, id: string) {
  await db.transaction(async (tx) => {
    await tx.delete(rules).where(eq(rules.id, id));
    await applyRuleEdit(tx);
  });
}

export async function moveRule(db: DB, id: string, by: -1 | 1) {
  await db.transaction(async (tx) => {
    const list = await tx.select().from(rules).orderBy(asc(rules.priority));
    const at = list.findIndex((r) => r.id === id);
    const other = list[at + by];
    if (at < 0 || !other) return;
    await tx
      .update(rules)
      .set({ priority: other.priority })
      .where(eq(rules.id, id));
    await tx
      .update(rules)
      .set({ priority: list[at].priority })
      .where(eq(rules.id, other.id));
    await applyRuleEdit(tx);
  });
}

// Undo

export async function undoLast(db: DB): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [last] = await tx
      .select()
      .from(undoLog)
      .orderBy(desc(undoLog.id))
      .limit(1)
      .for("update");
    if (!last) return null;
    const { transactions: before, createdRuleId, merchantName } = last.payload;
    if (before.length)
      await tx.delete(splits).where(
        inArray(
          splits.transactionId,
          before.map((b) => b.id),
        ),
      );
    for (const { id, splits: parts, ...fields } of before) {
      const hit = await tx
        .update(transactions)
        .set(fields)
        .where(eq(transactions.id, id))
        .returning({ id: transactions.id });
      if (hit.length && parts.length)
        await tx.insert(splits).values(
          parts.map((p) => ({
            ...p,
            id: crypto.randomUUID(),
            transactionId: id,
          })),
        );
    }
    if (createdRuleId) {
      await tx.delete(rules).where(eq(rules.id, createdRuleId));
      await applyRules(tx);
    }
    if (merchantName)
      await writeName(tx, merchantName.merchantKey, merchantName.name);
    await tx.delete(undoLog).where(eq(undoLog.id, last.id));
    return last.label;
  });
}

// Categories

export async function createCategory(
  db: DB,
  name: string,
  kind: "expense" | "income" | "transfer",
) {
  const [last] = await db
    .select({ s: max(categories.sort) })
    .from(categories)
    .where(eq(categories.system, false));
  const made = await db
    .insert(categories)
    .values({ id: crypto.randomUUID(), name, kind, sort: (last.s ?? 0) + 1 })
    .onConflictDoNothing()
    .returning({ id: categories.id });
  if (!made.length) throw new UserError(`"${name}" already exists.`);
}

export async function renameCategory(db: DB, id: string, name: string) {
  const [clash] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.name, name), ne(categories.id, id)));
  if (clash) throw new UserError(`"${name}" already exists.`);
  await db.update(categories).set({ name }).where(eq(categories.id, id));
}

/** Moves everything to another category, then removes the empty one. */
export async function mergeCategory(db: DB, from: string, into: string) {
  await db.transaction(async (tx) => {
    const list = await tx.select().from(categories);
    const source = list.find((c) => c.id === from);
    if (
      !source ||
      source.system ||
      from === into ||
      !list.some((c) => c.id === into)
    )
      throw new UserError("Those categories can't be merged.");
    if (into === UNCATEGORIZED || into === PERSONAL_PAYMENTS)
      throw new UserError("Choose an ordinary category to merge into.");
    const where = { categoryId: into };
    await tx
      .update(transactions)
      .set(where)
      .where(eq(transactions.categoryId, from));
    await tx.update(splits).set(where).where(eq(splits.categoryId, from));
    await tx.update(rules).set(where).where(eq(rules.categoryId, from));
    // Saved undo steps may name the category that is about to go.
    await tx.delete(undoLog);
    await tx.delete(categories).where(eq(categories.id, from));
  });
}
