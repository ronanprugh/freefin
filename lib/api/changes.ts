import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { bankLinks, budgets, transactions } from "@/db/schema";
import { hasCondition } from "@/lib/classify";
import * as banks from "@/lib/server/bank-sync";
import { loadCategories, loadRecurring, loadRules } from "@/lib/server/queries";
import { mine, type Scope } from "@/lib/server/scope";
import * as store from "@/lib/server/transactions";
import type { RuleConditions } from "@/lib/types";
import {
  action,
  category,
  dollars,
  findCategory,
  id,
  toCents,
  usd,
} from "./define";
import { findAccount } from "./reads";

const { UserError } = store;
const txnId = id.describe("A transaction's id, from search_transactions.");

async function findTxn(q: Scope, id: string) {
  const [t] = await q.db
    .select({
      amountCents: transactions.amountCents,
      merchantKey: transactions.merchantKey,
    })
    .from(transactions)
    .where(mine(q, transactions, eq(transactions.id, id)));
  if (!t) throw new UserError("That transaction no longer exists.");
  return t;
}

export const CHANGES = [
  action({
    name: "set_category",
    title: "Set a category",
    description:
      "Changes the category of the given transactions. With whole_merchant, give one transaction, and every one from the same merchant changes. In a group, personal payments still waiting in Review are skipped, because each needs its own answer. Can be undone with undo_last.",
    access: "change",
    input: z.object({
      transaction_ids: z.array(id).min(1).max(500),
      category,
      whole_merchant: z.boolean().default(false),
    }),
    work: async (q, v) => {
      const { id: to, name } = await findCategory(v.category);
      const ids = [...new Set(v.transaction_ids)];
      if (v.whole_merchant && ids.length > 1)
        throw new UserError("Give one transaction with whole_merchant.");
      const r = v.whole_merchant
        ? await store.setCategoryForMerchant(q, ids[0], to)
        : await store.setCategory(q, ids, to);
      if (!r.updated && !r.skipped)
        throw new UserError("None of those transactions exist.");
      return { category: name, updated: r.updated, skipped: r.skipped };
    },
  }),
  action({
    name: "split_transaction",
    title: "Split a transaction",
    description:
      "Divides one transaction between two or more categories. Part amounts are positive dollars and must add up to its full size. Can be undone.",
    access: "change",
    input: z.object({
      transaction_id: txnId,
      parts: z
        .array(z.object({ category, amount: dollars.positive() }))
        .min(2)
        .max(20),
    }),
    work: async (q, v) => {
      const t = await findTxn(q, v.transaction_id);
      const sign = t.amountCents < 0 ? -1 : 1;
      const parts = [];
      for (const p of v.parts)
        parts.push({
          categoryId: (await findCategory(p.category)).id,
          amountCents: sign * toCents(p.amount),
        });
      await store.saveSplits(q, v.transaction_id, parts);
      return { split_into: parts.length };
    },
  }),
  action({
    name: "set_note",
    title: "Set a note",
    description:
      "Replaces a transaction's note. An empty note removes it. Can be undone.",
    access: "change",
    input: z.object({ transaction_id: txnId, note: z.string().max(500) }),
    work: async (q, v) => {
      await store.saveNote(q, v.transaction_id, v.note);
      return { saved: true };
    },
  }),
  action({
    name: "rename_merchant",
    title: "Rename a merchant",
    description:
      "Changes how a merchant's name shows on all its transactions. Give any one of them. An empty name goes back to the bank's. Can be undone.",
    access: "change",
    input: z.object({ transaction_id: txnId, name: z.string().max(100) }),
    work: async (q, v) => {
      await store.renameMerchant(q, v.transaction_id, v.name);
      return { saved: true };
    },
  }),
  action({
    name: "resolve_review",
    title: "Answer a review",
    description:
      "Settles one transaction from list_review. accept keeps it as it is, and restore brings back the category it had before the bank changed it. To give it another category, use set_category instead. Can be undone.",
    access: "change",
    input: z.object({
      transaction_id: txnId,
      choice: z.enum(["accept", "restore"]),
    }),
    work: async (q, v) => {
      if (v.choice === "accept") await store.acceptReview(q, v.transaction_id);
      else await store.restorePrevious(q, v.transaction_id);
      return { done: v.choice };
    },
  }),
  action({
    name: "save_rule",
    title: "Save a rule",
    description:
      "Creates a rule that sorts matching transactions now and in future, or replaces the one with the given rule_id. All conditions must match, and at least one is needed. Call it with preview first to see what would match. A new rule goes to the top and can be undone. Replacing one clears the undo history.",
    access: "change",
    undoable: false,
    input: z.object({
      rule_id: id.optional().describe("Only to replace a rule."),
      category,
      text: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe("Words in the merchant or bank description."),
      same_merchant_as: id
        .optional()
        .describe("A transaction's id, to match its merchant."),
      direction: z.enum(["in", "out"]).optional(),
      min_amount: dollars.min(0).optional(),
      max_amount: dollars.min(0).optional(),
      account: z
        .string()
        .max(200)
        .optional()
        .describe("An account's name or id."),
      preview: z
        .boolean()
        .default(false)
        .describe("Only count what would match, and save nothing."),
    }),
    work: async (q, v) => {
      const to = await findCategory(v.category);
      const conditions: RuleConditions = {
        ...(v.text && { text: v.text }),
        ...(v.same_merchant_as && {
          merchantKey: (await findTxn(q, v.same_merchant_as)).merchantKey,
        }),
        ...(v.direction && { direction: v.direction }),
        ...(v.min_amount !== undefined && { minCents: toCents(v.min_amount) }),
        ...(v.max_amount !== undefined && { maxCents: toCents(v.max_amount) }),
        ...(v.account && { accountId: (await findAccount(v.account)).id }),
      };
      if (!hasCondition(conditions))
        throw new UserError("Add at least one condition.");
      if ((v.min_amount ?? 0) > (v.max_amount ?? Infinity))
        throw new UserError("The lowest amount is above the highest.");
      if (v.rule_id && !(await loadRules()).some((r) => r.id === v.rule_id))
        throw new UserError("That rule doesn't exist.");
      if (v.preview) {
        const p = await store.previewRule(q, conditions);
        return {
          saved: false,
          matches: p.matches,
          sorted_by_hand_and_left_alone: p.manual,
          examples: p.examples.map((e) => ({
            date: e.date,
            merchant: e.label,
            amount: usd(e.amountCents),
          })),
        };
      }
      const r = await store.saveRule(q, {
        id: v.rule_id,
        conditions,
        categoryId: to.id,
      });
      return { saved: true, category: to.name, updated: r.updated };
    },
  }),
  action({
    name: "change_rule",
    title: "Change a rule",
    description:
      "Turns a rule on or off, or moves it up or down one place, then sorts transactions again. This clears the undo history.",
    access: "change",
    undoable: false,
    input: z.object({
      rule_id: id,
      change: z.enum(["on", "off", "up", "down"]),
    }),
    work: async (q, v) => {
      if (!(await loadRules()).some((r) => r.id === v.rule_id))
        throw new UserError("That rule doesn't exist.");
      if (v.change === "up" || v.change === "down")
        await store.moveRule(q, v.rule_id, v.change === "up" ? -1 : 1);
      else await store.setRuleEnabled(q, v.rule_id, v.change === "on");
      return { done: v.change };
    },
  }),
  action({
    name: "save_category",
    title: "Save a category",
    description:
      "Creates a category, or renames the one with the given category_id. A new one needs a kind: expense counts as spending, income as income, and transfer as neither. undo_last doesn't cover this.",
    access: "change",
    undoable: false,
    input: z.object({
      category_id: id.optional().describe("Only to rename a category."),
      name: z.string().trim().min(1).max(60),
      kind: z.enum(["expense", "income", "transfer"]).optional(),
    }),
    work: async (q, v) => {
      if (v.category_id) {
        if (!(await loadCategories()).some((c) => c.id === v.category_id))
          throw new UserError("That category doesn't exist.");
        await store.renameCategory(q, v.category_id, v.name);
      } else {
        if (!v.kind) throw new UserError("A new category needs a kind.");
        await store.createCategory(q, v.name, v.kind);
      }
      return { saved: v.name };
    },
  }),
  action({
    name: "set_budget",
    title: "Set budget targets",
    description:
      "Sets monthly spending targets. Categories left out don't change, and a target of null removes one. The answer has each earlier target, because undo_last doesn't cover this.",
    access: "change",
    undoable: false,
    input: z.object({
      targets: z
        .array(
          z.object({
            category,
            target: dollars
              .min(0.01)
              .nullable()
              .describe("Dollars a month, or null for none."),
          }),
        )
        .min(1)
        .max(100),
    }),
    work: async (q, v) => {
      const before = await q.db.select().from(budgets).where(mine(q, budgets));
      const list = [];
      for (const t of v.targets) {
        const { id, name } = await findCategory(t.category);
        list.push({
          name,
          categoryId: id,
          cents: t.target === null ? null : toCents(t.target),
        });
      }
      await store.saveBudget(q, list);
      return {
        saved: list.map((t) => {
          const was = before.find((b) => b.categoryId === t.categoryId);
          return {
            category: t.name,
            target: t.cents === null ? null : usd(t.cents),
            previous_target: was ? usd(was.cents) : null,
          };
        }),
      };
    },
  }),
  action({
    name: "mark_recurring",
    title: "Mark as recurring or not",
    description:
      "Takes a wrong guess off the recurring list, or puts back one that was taken off. It can't add a charge the app didn't find. Use an id from list_recurring.",
    access: "change",
    input: z.object({
      id: id.describe("From list_recurring."),
      recurring: z.boolean(),
    }),
    work: async (q, v) => {
      const r = await loadRecurring();
      const list = v.recurring ? r.hidden : [...r.active, ...r.stopped];
      const item = list.find((x) => x.id === v.id);
      if (!item)
        throw new UserError(
          v.recurring
            ? "That isn't one of the charges marked as not recurring."
            : "That isn't on the recurring list.",
        );
      if (v.recurring) await store.showRecurring(q, item);
      else
        await store.hideRecurring(q, {
          merchantKey: item.merchantKey,
          period: item.period,
          cents: item.cents,
        });
      return { merchant: item.label, recurring: v.recurring };
    },
  }),
  action({
    name: "sync_banks",
    title: "Sync banks",
    description:
      "Gets the newest transactions and balances from every linked bank. It can take a minute, and also runs by itself once a day, so only call it when the user wants the latest.",
    access: "change",
    input: z.object({}),
    work: async (q) => {
      const links = await q.db
        .select({ id: bankLinks.id, name: bankLinks.name })
        .from(bankLinks)
        .where(mine(q, bankLinks));
      if (!links.length)
        throw new UserError("No banks are linked. Link one in Settings.");
      const results = [];
      for (const { id, name } of links)
        try {
          const r = await banks.syncLink(q, id);
          results.push({ bank: name, synced: true, ...r });
        } catch (e) {
          if (!(e instanceof UserError)) throw e;
          results.push({ bank: name, synced: false, problem: e.message });
        }
      return { banks: results };
    },
  }),
  action({
    name: "undo_last",
    title: "Undo the last change",
    description:
      "Undoes the newest change to transactions, merchant names or a new rule, whoever made it, in the app or here. Call it again to go further back.",
    access: "change",
    input: z.object({}),
    work: async (q) => ({ undone: await store.undoLast(q) }),
  }),
];
