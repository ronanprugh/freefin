import "server-only";
import { z } from "zod";
import { combine, type Held } from "@/lib/holdings";
import { groupOf, totalByDay, totalNow } from "@/lib/net-worth";
import type { Recurring } from "@/lib/recurring";
import {
  countByCategory,
  currentDay,
  latestMonth,
  loadAccounts,
  loadBalances,
  loadBudget,
  loadCategories,
  loadHoldings,
  loadIncome,
  loadInvestments,
  loadRecurring,
  loadRules,
  loadSpending,
  loadTxns,
  type TxnView,
} from "@/lib/server/queries";
import { UserError } from "@/lib/server/transactions";
import { addDays } from "@/lib/dates";
import {
  action,
  category,
  categoryNames,
  day,
  dollars,
  findCategory,
  month,
  toCents,
  usd,
} from "./define";

const year = z.string().regex(/^20\d{2}$/, "Use a year like 2026.");

/** Money out is negative. */
const txnShape = (t: TxnView, name: (id: string) => string) => ({
  id: t.id,
  date: t.date,
  merchant: t.label,
  bank_description: t.description,
  amount: usd(t.amountCents),
  category: name(t.categoryId),
  account: t.account,
  ...(t.pending && { pending: true }),
  ...(t.note && { note: t.note }),
  ...(t.reviewReason && { needs_review: t.reviewReason }),
  ...(t.splits.length && {
    split: t.splits.map((s) => ({
      category: name(s.categoryId),
      amount: usd(s.amountCents),
    })),
  }),
});

const recurringShape = (r: Recurring, name: (id: string) => string) => ({
  id: r.id,
  merchant: r.label,
  every: r.period,
  amount: usd(r.cents),
  ...(r.varies && { amount_varies: true }),
  ...(r.was !== null && { previous_amount: usd(r.was) }),
  next_date: r.next,
  last_date: r.charges[0].date,
  times_charged: r.charges.length,
  category: name(r.categoryId),
  account: r.account,
});

const holdingShape = (h: Held & { accounts?: string[] }) => ({
  name: h.name,
  ticker: h.ticker,
  ...(!h.cash && { shares: h.quantity, price: h.price }),
  value: usd(h.cents),
  cost: h.costCents === null ? null : usd(h.costCents),
  accounts: h.accounts ?? [h.account],
});

/** A name or an id. */
async function findAccount(typed: string) {
  const list = await loadAccounts();
  const text = typed.trim().toLowerCase();
  const found =
    list.find((a) => a.id === typed) ??
    list.find((a) =>
      [a.name, a.original].some((n) => n.toLowerCase() === text),
    );
  if (!found)
    throw new UserError(
      `There's no account called "${typed}". Use one of: ${list.map((a) => a.name).join(", ")}.`,
    );
  return found;
}

export const READS = [
  action({
    name: "search_transactions",
    title: "Search transactions",
    description:
      "Finds transactions, newest first. Every filter is optional and they combine. Amounts are dollars, and money out is negative. The totals cover every match, not just the ones returned, and include transfers, so use get_spending for spending.",
    access: "read",
    input: z.object({
      text: z
        .string()
        .max(200)
        .optional()
        .describe("Words in the merchant, bank description or note."),
      from: day.optional().describe("First date, YYYY-MM-DD."),
      to: day.optional().describe("Last date, YYYY-MM-DD, included."),
      category: category.optional(),
      account: z
        .string()
        .max(200)
        .optional()
        .describe("An account's name or id, from list_accounts."),
      direction: z.enum(["in", "out"]).optional(),
      min_amount: dollars
        .min(0)
        .optional()
        .describe("Smallest size in dollars, ignoring direction."),
      max_amount: dollars
        .min(0)
        .optional()
        .describe("Largest size in dollars, ignoring direction."),
      limit: z.number().int().min(1).max(200).default(50),
      offset: z.number().int().min(0).default(0),
    }),
    work: async (_q, v) => {
      const name = await categoryNames();
      const wanted = v.category ? (await findCategory(v.category)).id : null;
      const account = v.account ? await findAccount(v.account) : null;
      const text = v.text?.trim().toLowerCase();
      const found = (
        await loadTxns({
          from: v.from,
          before: v.to && addDays(v.to, 1),
          accountId: account?.id,
        })
      ).filter((t) => {
        const size = Math.abs(t.amountCents);
        return (
          (!text ||
            [t.label, t.description, t.note ?? ""]
              .join("\n")
              .toLowerCase()
              .includes(text)) &&
          (!wanted ||
            (t.splits.length ? t.splits : [t]).some(
              (p) => p.categoryId === wanted,
            )) &&
          (!v.direction || t.amountCents > 0 === (v.direction === "in")) &&
          (v.min_amount === undefined || size >= toCents(v.min_amount)) &&
          (v.max_amount === undefined || size <= toCents(v.max_amount))
        );
      });
      const end = v.offset + v.limit;
      const total = (sign: 1 | -1) =>
        usd(
          found
            .filter((t) => Math.sign(t.amountCents) === sign)
            .reduce((n, t) => n + t.amountCents, 0),
        );
      return {
        matches: found.length,
        money_in: total(1),
        money_out: total(-1),
        next_offset: end < found.length ? end : null,
        transactions: found.slice(v.offset, end).map((t) => txnShape(t, name)),
      };
    },
  }),
  action({
    name: "get_spending",
    title: "Get a month's spending",
    description:
      "Spending for one month: the total, each category, top merchants, the change from the same day last month, and six months of totals. Transfers and investing aren't spending. Leave month out for the newest one.",
    access: "read",
    input: z.object({ month: month.optional() }),
    work: async (_q, v) => {
      const now = currentDay().slice(0, 7);
      const newest = await latestMonth();
      const asked = v.month ?? (newest && newest < now ? newest : now);
      const [{ summary: s, invested, inMonth }, name] = await Promise.all([
        loadSpending(asked),
        categoryNames(),
      ]);
      return {
        month: asked,
        so_far: inMonth,
        spent: usd(s.spent),
        income: usd(s.earned),
        change_from_same_day_last_month:
          s.difference === null ? null : usd(s.difference),
        categories: s.categories.map((c) => ({
          category: name(c.key),
          spent: usd(c.cents),
        })),
        top_merchants: s.merchants.map((m) => ({
          merchant: m.key,
          spent: usd(m.cents),
        })),
        months: s.trend.map((m) => ({ month: m.month, spent: usd(m.spent) })),
        added_to_investments: usd(invested.added),
      };
    },
  }),
  action({
    name: "get_budget",
    title: "Get the budget",
    description:
      "Monthly targets and how one month compares: spent, percent of the target, and pace, which is how much of the target would usually be spent by today, judging by when past spending fell in the month. State is over (past the target), ahead (spending faster than usual), on or under. Leave month out for this month. usual_spending is a typical month, for suggesting targets.",
    access: "read",
    input: z.object({ month: month.optional() }),
    work: async (_q, v) => {
      const now = currentDay().slice(0, 7);
      const asked = v.month ?? now;
      if (asked > now) throw new UserError("That month hasn't started yet.");
      const [{ budget: b, inMonth, choices, usualIncome }, name] =
        await Promise.all([loadBudget(asked), categoryNames()]);
      const shape = (l: Omit<(typeof b.lines)[number], "categoryId">) => ({
        target: usd(l.target),
        spent: usd(l.spent),
        percent_spent: l.percent,
        pace: usd(l.pace),
        state: l.state,
      });
      return {
        month: asked,
        so_far: inMonth,
        total: b.lines.length ? shape(b) : null,
        categories: b.lines.map((l) => ({
          category: name(l.categoryId),
          ...shape(l),
        })),
        without_target: b.rest.map((r) => ({
          category: name(r.categoryId),
          spent: usd(r.spent),
        })),
        usual_income: usd(usualIncome),
        usual_spending: choices
          .filter((c) => c.usual > 0)
          .map((c) => ({ category: c.name, spent: usd(c.usual) })),
      };
    },
  }),
  action({
    name: "get_income",
    title: "Get income",
    description:
      "Income by type and source, for one month or one year. Leave both out for the newest month. Investment income is separate, because it stays in the investment accounts.",
    access: "read",
    input: z.object({ month: month.optional(), year: year.optional() }),
    work: async (_q, v) => {
      if (v.month && v.year) throw new UserError("Give a month or a year.");
      const data = await loadIncome(v);
      const asked = v.month ?? v.year;
      if (!data || (asked && asked !== (data.month ?? data.year)))
        return { period: asked ?? null, total: 0, types: [], months: [] };
      const { view } = data;
      return {
        period: data.month ?? data.year,
        total: usd(view.total),
        monthly_average: view.average === null ? null : usd(view.average),
        types: view.types.map((t) => ({
          type: t.name,
          amount: usd(t.cents),
          sources: t.sources.map((s) => ({
            source: s.name,
            amount: usd(s.cents),
          })),
        })),
        months: view.months.map((m) => ({
          month: m.month,
          paychecks: usd(m.pay),
          other: usd(m.other),
        })),
        investment_income: usd(view.invested),
        waiting_in_review: {
          count: view.waiting.count,
          amount: usd(view.waiting.cents),
        },
      };
    },
  }),
  action({
    name: "list_recurring",
    title: "List recurring charges",
    description:
      "Charges that repeat monthly or yearly at the same or a similar amount, with the next expected date. Also lists ones that stopped in the last year and ones the user marked as not recurring. Use an id with mark_recurring.",
    access: "read",
    input: z.object({}),
    work: async () => {
      const [r, name] = await Promise.all([loadRecurring(), categoryNames()]);
      const sum = (period: string) =>
        r.active
          .filter((x) => x.period === period)
          .reduce((n, x) => n + x.cents, 0);
      const shape = (x: Recurring) => recurringShape(x, name);
      return {
        monthly_total: usd(sum("month")),
        yearly_charges_total: usd(sum("year")),
        cost_per_year: usd(sum("month") * 12 + sum("year")),
        active: r.active.map(shape),
        stopped: r.stopped.map(shape),
        marked_not_recurring: r.hidden.map(shape),
      };
    },
  }),
  action({
    name: "list_accounts",
    title: "List accounts",
    description:
      "Every account with its latest balance. What is owed on cards and loans is negative. Accounts filled from CSV files have no balance.",
    access: "read",
    input: z.object({}),
    work: async () => ({
      accounts: (await loadBalances()).map((a) => {
        const last = a.balances.at(-1);
        return {
          id: a.id,
          name: a.name,
          bank: a.bank,
          last_four: a.mask,
          group: groupOf(a),
          balance: last ? usd(last.cents) : null,
          as_of: last?.day ?? null,
          syncs: a.live,
        };
      }),
    }),
  }),
  action({
    name: "get_net_worth",
    title: "Get net worth",
    description:
      "Net worth now, and its history as one figure per month. Figures marked as estimated were worked out from transactions and past prices.",
    access: "read",
    input: z.object({
      from: month.optional().describe("First month to include."),
    }),
    work: async (_q, v) => {
      const accounts = await loadBalances();
      const now = totalNow(accounts);
      const owed = totalNow(
        accounts.filter((a) => a.live && a.owed && a.balances.length),
      );
      // Each month's last figure.
      const months = new Map(
        totalByDay(accounts).map((p) => [p.day.slice(0, 7), p]),
      );
      return {
        net_worth: now === null ? null : usd(now),
        owed: owed === null ? 0 : usd(owed),
        history: [...months.values()]
          .filter((p) => !v.from || p.day.slice(0, 7) >= v.from)
          .map((p) => ({
            date: p.day,
            net_worth: usd(p.cents),
            ...(p.estimated && { estimated: true }),
          })),
      };
    },
  }),
  action({
    name: "get_investments",
    title: "Get investments",
    description:
      "What the investment accounts are worth and hold now, plus one year of money added, taken out, dividends, fees and purchases. Leave year out for the newest one.",
    access: "read",
    input: z.object({ year: year.optional() }),
    work: async (_q, v) => {
      const [data, holdings] = await Promise.all([
        loadInvestments(v.year),
        loadHoldings(),
      ]);
      if (!data) return { value: null, accounts: [], holdings: [], year: null };
      if (v.year && data.year !== v.year)
        throw new UserError(`There's no investment activity in ${v.year}.`);
      const { view } = data;
      return {
        value: data.value === null ? null : usd(data.value),
        accounts: data.held.map((a) => ({
          id: a.id,
          name: a.name,
          balance: a.balances.length ? usd(a.balances.at(-1)!.cents) : null,
        })),
        holdings: combine(holdings).map(holdingShape),
        year: {
          year: data.year,
          added: usd(view.added),
          taken_out: usd(view.taken),
          dividends_and_interest: usd(view.income),
          reinvested: usd(view.reinvested),
          fees: usd(view.fees),
          bought: view.bought.map((b) => ({
            name: b.name,
            amount: usd(b.cents),
          })),
          sold: view.sold.map((b) => ({ name: b.name, amount: usd(b.cents) })),
        },
      };
    },
  }),
  action({
    name: "list_review",
    title: "List what needs review",
    description:
      "Transactions waiting for the user's answer, and why: personal_payment (what was it for?), uncategorized, changed (the bank changed it since the user sorted it) or missing (the bank no longer lists it). Ask the user rather than guessing what a personal payment was for.",
    access: "read",
    input: z.object({}),
    work: async () => {
      const [txns, name] = await Promise.all([
        loadTxns({ review: true }),
        categoryNames(),
      ]);
      return {
        count: txns.length,
        transactions: txns.slice(0, 200).map((t) => ({
          ...txnShape(t, name),
          ...(t.previous && {
            before: {
              date: t.previous.date,
              amount: usd(t.previous.amountCents),
              merchant: t.previous.label,
              category: name(t.previous.categoryId),
            },
          }),
        })),
      };
    },
  }),
  action({
    name: "list_categories",
    title: "List categories",
    description:
      "Every category with its kind and how many transactions it has. Only the expense kind counts as spending.",
    access: "read",
    input: z.object({}),
    work: async () => {
      const [list, counts] = await Promise.all([
        loadCategories(),
        countByCategory(),
      ]);
      return {
        categories: list.map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.kind,
          transactions: counts.get(c.id) ?? 0,
        })),
      };
    },
  }),
  action({
    name: "list_rules",
    title: "List rules",
    description:
      "The user's rules in order. The first one that matches a transaction decides its category. A transaction the user sorted by hand is never changed by a rule.",
    access: "read",
    input: z.object({}),
    work: async () => {
      const [rules, name, accounts] = await Promise.all([
        loadRules(),
        categoryNames(),
        loadAccounts(),
      ]);
      return {
        rules: rules.map(({ id, enabled, categoryId, conditions: c }) => ({
          id,
          on: enabled,
          category: name(categoryId),
          when: {
            ...(c.text && { text: c.text }),
            ...(c.merchantKey && { merchant: c.merchantKey }),
            ...(c.direction && { direction: c.direction }),
            ...(c.minCents !== undefined && { min_amount: usd(c.minCents) }),
            ...(c.maxCents !== undefined && { max_amount: usd(c.maxCents) }),
            ...(c.accountId && {
              account:
                accounts.find((a) => a.id === c.accountId)?.name ?? c.accountId,
            }),
          },
        })),
      };
    },
  }),
];

export { findAccount };
