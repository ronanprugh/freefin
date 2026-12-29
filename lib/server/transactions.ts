import "server-only";
import type { Hidden } from "@/lib/recurring";
import { asc, desc, eq, inArray, max, min, ne } from "drizzle-orm";
import {
  accounts,
  budgets,
  categories,
  csvProfiles,
  merchantNames,
  rules,
  splits,
  transactions,
  undoLog,
  bankLinks,
  plaidKeys,
  recurringHidden,
  uploads,
} from "@/db/schema";
import { canBudget } from "@/lib/budget";
import { classify, ruleMatches } from "@/lib/classify";
import { findAccount } from "@/lib/import/accounts";
import { askedTooLongAgo } from "@/lib/server/review";
import { inTransaction, mine, type Scope } from "@/lib/server/scope";
import { ownTransfers } from "@/lib/transfers";
import {
  GUESSES,
  PERSONAL_PAYMENTS,
  UNCATEGORIZED,
  type AccountKind,
  type CategorySource,
  type ClassificationSnapshot,
  type ReviewReason,
  type RuleConditions,
  type SplitPart,
  type UndoPayload,
} from "@/lib/types";

type Row = typeof transactions.$inferSelect;

/** An error whose message is written for the owner. */
export class UserError extends Error {}

export async function loadContext(q: Scope) {
  return {
    rules: await q.db
      .select()
      .from(rules)
      .where(mine(q, rules))
      .orderBy(asc(rules.priority)),
    categories: await q.db
      .select()
      .from(categories)
      .where(mine(q, categories))
      .orderBy(asc(categories.sort)),
  };
}

/** Waiting for the owner's answer. A rule may give it, a bulk edit may not. */
const awaitingAnswer = (t: Row) =>
  t.categorySource === "personal" && !askedTooLongAgo(t);

/** Why a transaction still needs a look, leaving "missing" aside. */
export function openQuestion(
  t: Pick<Row, "previous" | "categorySource">,
): ReviewReason | null {
  if (t.previous) return "changed";
  if (t.categorySource === "personal") return "personal_payment";
  return t.categorySource === "none" ? "uncategorized" : null;
}

async function snapshot(
  q: Scope,
  rows: Row[],
): Promise<ClassificationSnapshot[]> {
  if (!rows.length) return [];
  const parts = await q.db
    .select()
    .from(splits)
    .where(
      mine(
        q,
        splits,
        inArray(
          splits.transactionId,
          rows.map((r) => r.id),
        ),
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

async function record(q: Scope, label: string, payload: UndoPayload) {
  await q.db.insert(undoLog).values({ userId: q.userId, label, payload });
}

const byIds = (q: Scope, ids: string[]) =>
  q.db
    .select()
    .from(transactions)
    .where(mine(q, transactions, inArray(transactions.id, ids)));

async function one(q: Scope, id: string): Promise<Row> {
  const [t] = await byIds(q, [id]);
  if (!t) throw new UserError("That transaction no longer exists.");
  return t;
}

async function writeManual(q: Scope, ids: string[], categoryId: string) {
  await q.db
    .delete(splits)
    .where(mine(q, splits, inArray(splits.transactionId, ids)));
  await q.db
    .update(transactions)
    .set({
      categoryId,
      categorySource: "manual",
      ruleId: null,
      reviewReason: null,
      previous: null,
    })
    .where(mine(q, transactions, inArray(transactions.id, ids)));
}

/**
 * Sets a category by hand. With several selected, unanswered personal payments
 * are left alone, because each one needs its own answer.
 */
export async function setCategory(
  q: Scope,
  ids: string[],
  categoryId: string,
  /** The one transaction the owner is answering for, when there is one. */
  answering: string | null = ids.length === 1 ? ids[0] : null,
) {
  return inTransaction(q, async (tx) => {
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
  q: Scope,
  id: string,
  categoryId: string,
) {
  const t = await one(q, id);
  const rows = await q.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(mine(q, transactions, eq(transactions.merchantKey, t.merchantKey)));
  return setCategory(
    q,
    rows.map((r) => r.id),
    categoryId,
    id,
  );
}

export async function saveSplits(q: Scope, id: string, parts: SplitPart[]) {
  await inTransaction(q, async (tx) => {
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
    await tx.db.insert(splits).values(
      parts.map((p) => ({
        ...p,
        id: crypto.randomUUID(),
        transactionId: id,
        userId: tx.userId,
      })),
    );
  });
}

export async function saveNote(q: Scope, id: string, note: string) {
  await inTransaction(q, async (tx) => {
    const t = await one(tx, id);
    await record(tx, "Note", { transactions: await snapshot(tx, [t]) });
    await tx.db
      .update(transactions)
      .set({ note: note.trim() || null })
      .where(mine(tx, transactions, eq(transactions.id, id)));
  });
}

export async function renameMerchant(q: Scope, id: string, name: string) {
  await inTransaction(q, async (tx) => {
    const { merchantKey } = await one(tx, id);
    const [before] = await tx.db
      .select()
      .from(merchantNames)
      .where(
        mine(tx, merchantNames, eq(merchantNames.merchantKey, merchantKey)),
      );
    await record(tx, "Merchant name", {
      transactions: [],
      merchantName: { merchantKey, name: before?.name ?? null },
    });
    await writeName(tx, merchantKey, name.trim() || null);
  });
}

async function writeName(q: Scope, merchantKey: string, name: string | null) {
  if (name === null)
    await q.db
      .delete(merchantNames)
      .where(
        mine(q, merchantNames, eq(merchantNames.merchantKey, merchantKey)),
      );
  else
    await q.db
      .insert(merchantNames)
      .values({ userId: q.userId, merchantKey, name })
      .onConflictDoUpdate({
        target: [merchantNames.userId, merchantNames.merchantKey],
        set: { name },
      });
}

/** Keeps a reviewed transaction as it is, making the choice the owner's. */
export async function acceptReview(q: Scope, id: string) {
  await inTransaction(q, async (tx) => {
    const t = await one(tx, id);
    await record(tx, "Review", { transactions: await snapshot(tx, [t]) });
    // Keeping a missing transaction says nothing about its category.
    const rejudge = t.reviewReason === "missing";
    const next = rejudge
      ? // Without its bank ID, a daily sync won't ask about it again.
        { reviewReason: openQuestion(t), externalId: null }
      : {
          categorySource: "manual" as const,
          ruleId: null,
          reviewReason: null,
          previous: null,
        };
    await tx.db
      .update(transactions)
      .set(next)
      .where(mine(tx, transactions, eq(transactions.id, id)));
  });
}

export async function restorePrevious(q: Scope, id: string) {
  await inTransaction(q, async (tx) => {
    const t = await one(tx, id);
    const old = t.previous;
    if (!old) throw new UserError("There's no earlier category to restore.");
    const known = new Set(
      (
        await tx.db
          .select({ id: categories.id })
          .from(categories)
          .where(mine(tx, categories))
      ).map((c) => c.id),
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
      await tx.db.insert(splits).values(
        old.splits.map((s) => ({
          ...s,
          id: crypto.randomUUID(),
          transactionId: id,
          userId: tx.userId,
        })),
      );
  });
}

/** Only for transactions a later upload no longer contained. */
export async function deleteMissing(q: Scope, id: string) {
  const gone = await q.db
    .delete(transactions)
    .where(
      mine(
        q,
        transactions,
        eq(transactions.id, id),
        eq(transactions.reviewReason, "missing"),
      ),
    )
    .returning({ id: transactions.id });
  if (!gone.length)
    throw new UserError("Only missing transactions can be deleted.");
}

// Rules

/** Everything except what the owner set by hand. */
const AUTOMATIC: CategorySource[] = ["personal", "rule", ...GUESSES];

/** Finds what would be sorted differently now, among the given sources. */
async function resort(
  q: Scope,
  sources: CategorySource[],
): Promise<{ row: Row; next: Partial<Row> }[]> {
  const context = await loadContext(q);
  const all = (
    await q.db
      .select({ t: transactions, kind: accounts.kind })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .where(mine(q, transactions))
  ).map(({ t, kind }) => ({ ...t, investment: kind === "investment" }));
  const own = await q.db
    .select({ id: accounts.id, name: accounts.name, mask: accounts.mask })
    .from(accounts)
    .where(mine(q, accounts));
  // Every row is looked at, whoever sorted it, since either side may be new.
  const paired = ownTransfers(
    all.filter((t) => t.reviewReason !== "missing"),
    own,
  );
  const rows = all.filter((t) => sources.includes(t.categorySource));
  return rows.flatMap((row) => {
    const next = classify(
      { ...row, ownTransfer: paired.has(row.id) },
      context.rules,
      context.categories,
    );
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
async function applyRuleEdit(q: Scope) {
  await q.db.delete(undoLog).where(mine(q, undoLog));
  return applyRules(q);
}

/** After an upload: new rows may complete a transfer or land in an investment. */
export const refreshGuesses = (q: Scope) => applyRules(q, GUESSES);

async function applyRules(q: Scope, sources = AUTOMATIC): Promise<Row[]> {
  const changes = await resort(q, sources);
  const groups = Map.groupBy(changes, (c) => JSON.stringify(c.next));
  for (const group of groups.values())
    await q.db
      .update(transactions)
      .set(group[0].next)
      .where(
        mine(
          q,
          transactions,
          inArray(
            transactions.id,
            group.map((c) => c.row.id),
          ),
        ),
      );
  return changes.map((c) => c.row);
}

export async function previewRule(q: Scope, conditions: RuleConditions) {
  const rows = (
    await q.db
      .select()
      .from(transactions)
      .where(mine(q, transactions))
      .orderBy(desc(transactions.date))
  ).filter((t) => ruleMatches(conditions, t));
  const free = rows.filter((t) => t.categorySource !== "manual");
  return {
    matches: free.length,
    manual: rows.length - free.length,
    examples: free.slice(0, 5).map((t) => ({
      id: t.id,
      date: t.date,
      label: t.merchant || t.description,
      amountCents: t.amountCents,
    })),
  };
}

export async function saveRule(
  q: Scope,
  input: { id?: string; conditions: RuleConditions; categoryId: string },
) {
  return inTransaction(q, async (tx) => {
    const { id, conditions, categoryId } = input;
    if (id) {
      await tx.db
        .update(rules)
        .set({ conditions, categoryId })
        .where(mine(tx, rules, eq(rules.id, id)));
      return { updated: (await applyRuleEdit(tx)).length };
    }
    // The newest rule goes first: it is the owner's latest correction.
    const [top] = await tx.db
      .select({ p: min(rules.priority) })
      .from(rules)
      .where(mine(tx, rules));
    const createdRuleId = crypto.randomUUID();
    await tx.db.insert(rules).values({
      id: createdRuleId,
      userId: tx.userId,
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

export async function setRuleEnabled(q: Scope, id: string, enabled: boolean) {
  await inTransaction(q, async (tx) => {
    await tx.db
      .update(rules)
      .set({ enabled })
      .where(mine(tx, rules, eq(rules.id, id)));
    await applyRuleEdit(tx);
  });
}

export async function deleteRule(q: Scope, id: string) {
  await inTransaction(q, async (tx) => {
    await tx.db.delete(rules).where(mine(tx, rules, eq(rules.id, id)));
    await applyRuleEdit(tx);
  });
}

export async function moveRule(q: Scope, id: string, by: -1 | 1) {
  await inTransaction(q, async (tx) => {
    const list = await tx.db
      .select()
      .from(rules)
      .where(mine(tx, rules))
      .orderBy(asc(rules.priority));
    const at = list.findIndex((r) => r.id === id);
    const other = list[at + by];
    if (at < 0 || !other) return;
    await tx.db
      .update(rules)
      .set({ priority: other.priority })
      .where(mine(tx, rules, eq(rules.id, id)));
    await tx.db
      .update(rules)
      .set({ priority: list[at].priority })
      .where(mine(tx, rules, eq(rules.id, other.id)));
    await applyRuleEdit(tx);
  });
}

// Undo

export async function undoLast(q: Scope): Promise<string | null> {
  return inTransaction(q, async (tx) => {
    const [last] = await tx.db
      .select()
      .from(undoLog)
      .where(mine(tx, undoLog))
      .orderBy(desc(undoLog.id))
      .limit(1)
      .for("update");
    if (!last) return null;
    const { transactions: before, createdRuleId, merchantName } = last.payload;
    if (before.length)
      await tx.db.delete(splits).where(
        mine(
          tx,
          splits,
          inArray(
            splits.transactionId,
            before.map((b) => b.id),
          ),
        ),
      );
    for (const { id, splits: parts, ...fields } of before) {
      const hit = await tx.db
        .update(transactions)
        .set(fields)
        .where(mine(tx, transactions, eq(transactions.id, id)))
        .returning({ id: transactions.id });
      if (hit.length && parts.length)
        await tx.db.insert(splits).values(
          parts.map((p) => ({
            ...p,
            id: crypto.randomUUID(),
            transactionId: id,
            userId: tx.userId,
          })),
        );
    }
    if (createdRuleId) {
      await tx.db
        .delete(rules)
        .where(mine(tx, rules, eq(rules.id, createdRuleId)));
      await applyRules(tx);
    }
    if (merchantName)
      await writeName(tx, merchantName.merchantKey, merchantName.name);
    await tx.db
      .delete(undoLog)
      .where(mine(tx, undoLog, eq(undoLog.id, last.id)));
    return last.label;
  });
}

// Categories

export async function createCategory(
  q: Scope,
  name: string,
  kind: "expense" | "income" | "transfer",
) {
  const [last] = await q.db
    .select({ s: max(categories.sort) })
    .from(categories)
    .where(mine(q, categories, eq(categories.system, false)));
  const made = await q.db
    .insert(categories)
    .values({
      id: crypto.randomUUID(),
      userId: q.userId,
      name,
      kind,
      sort: (last.s ?? 0) + 1,
    })
    .onConflictDoNothing()
    .returning({ id: categories.id });
  if (!made.length) throw new UserError(`"${name}" already exists.`);
}

export async function renameCategory(q: Scope, id: string, name: string) {
  const [clash] = await q.db
    .select()
    .from(categories)
    .where(
      mine(q, categories, eq(categories.name, name), ne(categories.id, id)),
    );
  if (clash) throw new UserError(`"${name}" already exists.`);
  await q.db
    .update(categories)
    .set({ name })
    .where(mine(q, categories, eq(categories.id, id)));
}

/** Moves everything to another category, then removes the empty one. */
export async function mergeCategory(q: Scope, from: string, into: string) {
  await inTransaction(q, async (tx) => {
    const list = await tx.db
      .select()
      .from(categories)
      .where(mine(tx, categories));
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
    await tx.db
      .update(transactions)
      .set(where)
      .where(mine(tx, transactions, eq(transactions.categoryId, from)));
    await tx.db
      .update(splits)
      .set(where)
      .where(mine(tx, splits, eq(splits.categoryId, from)));
    await tx.db
      .update(rules)
      .set(where)
      .where(mine(tx, rules, eq(rules.categoryId, from)));
    // A category without a target stays without one, so nothing is hidden.
    const targets = await tx.db
      .select()
      .from(budgets)
      .where(mine(tx, budgets, inArray(budgets.categoryId, [from, into])));
    if (targets.length === 2)
      await tx.db
        .update(budgets)
        .set({ cents: targets[0].cents + targets[1].cents })
        .where(mine(tx, budgets, eq(budgets.categoryId, into)));
    // Saved undo steps may name the category that is about to go.
    await tx.db.delete(undoLog).where(mine(tx, undoLog));
    await tx.db
      .delete(categories)
      .where(mine(tx, categories, eq(categories.id, from)));
  });
}

export async function hideRecurring(q: Scope, h: Hidden) {
  await q.db
    .insert(recurringHidden)
    .values({ userId: q.userId, ...h })
    .onConflictDoNothing();
}

export async function showRecurring(
  q: Scope,
  { merchantKey, period }: Pick<Hidden, "merchantKey" | "period">,
) {
  await q.db
    .delete(recurringHidden)
    .where(
      mine(
        q,
        recurringHidden,
        eq(recurringHidden.merchantKey, merchantKey),
        eq(recurringHidden.period, period),
      ),
    );
}

/** Sets monthly targets. Null removes one; categories left out don't change. */
export async function saveBudget(
  q: Scope,
  targets: { categoryId: string; cents: number | null }[],
) {
  await inTransaction(q, async (tx) => {
    const allowed = new Set(
      (await tx.db.select().from(categories).where(mine(tx, categories)))
        .filter(canBudget)
        .map((c) => c.id),
    );
    if (targets.some((t) => !allowed.has(t.categoryId)))
      throw new UserError("Only spending categories can have a target.");
    for (const { categoryId, cents } of targets) {
      if (cents === null)
        await tx.db
          .delete(budgets)
          .where(mine(tx, budgets, eq(budgets.categoryId, categoryId)));
      else
        await tx.db
          .insert(budgets)
          .values({ userId: q.userId, categoryId, cents })
          .onConflictDoUpdate({
            target: [budgets.userId, budgets.categoryId],
            set: { cents },
          });
    }
  });
}

/** Keeps the user, their sign-in and their categories. */
export async function deleteEverything(q: Scope) {
  await inTransaction(q, async (tx) => {
    // Splits go with their transactions.
    for (const table of [
      transactions,
      rules,
      merchantNames,
      recurringHidden,
      budgets,
      csvProfiles,
      undoLog,
      uploads,
      bankLinks,
      plaidKeys,
      accounts,
    ])
      await tx.db.delete(table).where(mine(tx, table));
  });
}

/** A fresh start that keeps rules, accounts and linked banks. */
export async function deleteTransactions(q: Scope) {
  return inTransaction(q, async (tx) => {
    const gone = await tx.db
      .delete(transactions)
      .where(mine(tx, transactions))
      .returning({ id: transactions.id });
    for (const table of [undoLog, uploads])
      await tx.db.delete(table).where(mine(tx, table));
    // So the next sync goes back to each account's start date.
    await tx.db
      .update(bankLinks)
      .set({ syncedAt: null })
      .where(mine(tx, bankLinks));
    return gone.length;
  });
}

// Accounts

/** An empty nickname goes back to the original name. */
export async function setNickname(q: Scope, id: string, text: string) {
  const list = (
    await q.db.select().from(accounts).where(mine(q, accounts))
  ).map((a) => ({ ...a, synced: a.bank !== null }));
  const account = list.find((a) => a.id === id);
  if (!account) throw new UserError("That account doesn't exist.");
  const nickname = text && text !== account.name ? text : null;
  // Uploads look accounts up by either name, so both must be unique.
  const others = list.filter((a) => a.id !== id);
  if (nickname && findAccount(others, nickname))
    throw new UserError("Another account already has that name.");
  await q.db
    .update(accounts)
    .set({ nickname })
    .where(mine(q, accounts, eq(accounts.id, id)));
}

export async function setAccountKind(q: Scope, id: string, kind: AccountKind) {
  return inTransaction(q, async (tx) => {
    await tx.db
      .update(accounts)
      .set({ kind })
      .where(mine(tx, accounts, eq(accounts.id, id)));
    return { updated: (await applyRuleEdit(tx)).length };
  });
}
