import "server-only";
import { findRecurring } from "@/lib/recurring";
import { PRESETS } from "@/lib/themes";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  lt,
  sql,
} from "drizzle-orm";
import { cache } from "react";
import {
  accounts,
  balances,
  bankAccounts,
  budgets,
  bankLinks,
  categories,
  holdings,
  merchantNames,
  recurringHidden,
  rules,
  splits,
  transactions,
  undoLog,
  users,
} from "@/db/schema";
import { builtInLogo } from "@/lib/bank-logos";
import { addMonths, daysInMonth, isMonth } from "@/lib/dates";
import {
  budgetFor,
  canBudget,
  pastMonths,
  USUAL_MONTHS,
  usualCents,
} from "@/lib/budget";
import { incomeFor } from "@/lib/income";
import { investmentYear } from "@/lib/investments";
import { totalByDay, totalNow, type Tracked } from "@/lib/net-worth";
import { requireUser } from "@/lib/server/auth";
import {
  askedTooLongAgo,
  currentDay,
  inReview,
  shownCategory,
} from "@/lib/server/review";
import { mine } from "@/lib/server/scope";
import { flows, investing, summarize, type Flow } from "@/lib/spending";
import {
  UNCATEGORIZED,
  type CategoryKind,
  type CategorySource,
  type PreviousState,
  type ReviewReason,
  type SplitPart,
} from "@/lib/types";

export interface CategoryView {
  id: string;
  name: string;
  kind: CategoryKind;
  system: boolean;
}

export interface TxnView {
  id: string;
  date: string;
  account: string;
  investment: boolean;
  label: string;
  description: string;
  amountCents: number;
  categoryId: string;
  source: CategorySource;
  reviewReason: ReviewReason | null;
  previous: PreviousState | null;
  bankCategory: string | null;
  note: string | null;
  pending: boolean;
  merchantKey: string;
  splits: SplitPart[];
}

export { currentDay };

export const loadCategories = cache(async (): Promise<CategoryView[]> => {
  const q = await requireUser();
  return q.db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
      system: categories.system,
    })
    .from(categories)
    .where(mine(q, categories))
    .orderBy(categories.sort, categories.name);
});

const shown = sql<string>`coalesce(${accounts.nickname}, ${accounts.name})`;

export async function loadAccounts() {
  const q = await requireUser();
  const links = await q.db
    .select({
      id: bankLinks.id,
      bank: bankLinks.name,
      saved: isNotNull(bankLinks.logo),
    })
    .from(bankLinks)
    .where(mine(q, bankLinks));
  const logos = links.filter((l) => l.saved || builtInLogo(l.bank));
  const list = await q.db
    .select({
      id: accounts.id,
      name: shown,
      original: accounts.name,
      nickname: accounts.nickname,
      bank: accounts.bank,
      mask: accounts.mask,
      kind: accounts.kind,
      owed: accounts.owed,
      subtype: accounts.subtype,
    })
    .from(accounts)
    .where(mine(q, accounts))
    .orderBy(shown);
  return list.map((a) => ({
    ...a,
    /** The bank link whose logo to show. */
    logo: logos.find((l) => l.bank === a.bank)?.id ?? null,
  }));
}

export async function loadLogo(linkId: string) {
  const q = await requireUser();
  const [link] = await q.db
    .select({ name: bankLinks.name, logo: bankLinks.logo })
    .from(bankLinks)
    .where(mine(q, bankLinks, eq(bankLinks.id, linkId)));
  return link ?? null;
}

export type AccountBalance = Awaited<ReturnType<typeof loadAccounts>>[number] &
  Tracked & { priced: boolean };

/** Every account with its balance on each day that has one. */
export async function loadBalances(): Promise<AccountBalance[]> {
  const q = await requireUser();
  const [list, linked, rows] = await Promise.all([
    loadAccounts(),
    q.db
      .select({ id: bankAccounts.accountId })
      .from(bankAccounts)
      .where(mine(q, bankAccounts)),
    q.db
      .select({
        accountId: balances.accountId,
        day: balances.day,
        cents: balances.cents,
        estimated: balances.estimated,
        priced: balances.priced,
      })
      .from(balances)
      .where(mine(q, balances))
      .orderBy(asc(balances.day)),
  ]);
  const live = new Set(linked.map((a) => a.id));
  const byAccount = Map.groupBy(rows, (r) => r.accountId);
  return list.map((a) => ({
    ...a,
    live: live.has(a.id),
    priced: byAccount.get(a.id)?.some((r) => r.priced) ?? false,
    balances: (byAccount.get(a.id) ?? []).map(({ day, cents, estimated }) => ({
      day,
      cents,
      estimated,
    })),
  }));
}

export type HoldingView = Awaited<ReturnType<typeof loadHoldings>>[number];

/** What each investment account held at its last sync, largest first. */
export async function loadHoldings(accountId?: string) {
  const q = await requireUser();
  return q.db
    .select({
      accountId: holdings.accountId,
      account: shown,
      securityId: holdings.securityId,
      name: holdings.name,
      ticker: holdings.ticker,
      cash: holdings.cash,
      quantity: holdings.quantity,
      price: holdings.price,
      cents: holdings.cents,
      costCents: holdings.costCents,
      day: holdings.day,
    })
    .from(holdings)
    .innerJoin(accounts, eq(accounts.id, holdings.accountId))
    .where(
      mine(
        q,
        holdings,
        accountId ? eq(holdings.accountId, accountId) : undefined,
      ),
    )
    .orderBy(desc(holdings.cents), holdings.name);
}

export async function loadShell() {
  const q = await requireUser();
  const [review] = await q.db
    .select({ n: count() })
    .from(transactions)
    .where(mine(q, transactions, inReview()));
  const [undo] = await q.db
    .select({ label: undoLog.label })
    .from(undoLog)
    .where(mine(q, undoLog))
    .orderBy(desc(undoLog.id))
    .limit(1);
  const links = await q.db
    .select({
      name: bankLinks.name,
      problem: bankLinks.problem,
      syncedAt: bankLinks.syncedAt,
    })
    .from(bankLinks)
    .where(mine(q, bankLinks));
  // Other failures often clear up by the next day.
  const stale = new Date().getTime() - 3 * 86_400_000;
  const stoppedBanks = links
    .filter(
      (l) =>
        l.problem === "sign-in" ||
        l.problem === "keys" ||
        (l.problem && l.syncedAt && l.syncedAt.getTime() < stale),
    )
    .map((l) => l.name);
  return { review: review.n, undo: undo?.label ?? null, stoppedBanks };
}

export const loadTheme = cache(async () => {
  const q = await requireUser();
  const [user] = await q.db
    .select({
      mode: users.theme,
      palette: users.palette,
      custom: users.customTheme,
    })
    .from(users)
    .where(eq(users.id, q.userId));
  const { mode = "system", palette = "retro", custom = null } = user ?? {};
  const colors =
    palette === "custom" ? (custom ?? PRESETS.retro) : PRESETS[palette];
  return { mode, palette, custom, colors: colors ?? PRESETS.retro };
});

export async function loadTxns(
  filter: {
    from?: string;
    before?: string;
    review?: boolean;
    investment?: boolean;
    accountId?: string;
  } = {},
): Promise<TxnView[]> {
  const q = await requireUser();
  const rows = await q.db
    .select({
      t: transactions,
      account: shown,
      kind: accounts.kind,
      name: merchantNames.name,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(
      merchantNames,
      and(
        eq(merchantNames.userId, transactions.userId),
        eq(merchantNames.merchantKey, transactions.merchantKey),
      ),
    )
    .where(
      mine(
        q,
        transactions,
        filter.from ? gte(transactions.date, filter.from) : undefined,
        filter.before ? lt(transactions.date, filter.before) : undefined,
        filter.review ? inReview() : undefined,
        filter.investment ? eq(accounts.kind, "investment") : undefined,
        filter.accountId
          ? eq(transactions.accountId, filter.accountId)
          : undefined,
      ),
    )
    .orderBy(desc(transactions.date), transactions.id);
  const parts = rows.length
    ? await q.db
        .select({ s: splits })
        .from(splits)
        .innerJoin(transactions, eq(transactions.id, splits.transactionId))
        .where(
          mine(
            q,
            splits,
            filter.from ? gte(transactions.date, filter.from) : undefined,
            filter.before ? lt(transactions.date, filter.before) : undefined,
          ),
        )
    : [];
  const byTxn = Map.groupBy(parts, (p) => p.s.transactionId);
  // A changed row remembers its account by the original name.
  const renamed = new Map(
    rows.some((r) => r.t.previous?.account)
      ? (await loadAccounts()).map((a) => [a.original, a.name])
      : [],
  );
  return rows.map(({ t, account, kind, name }) => ({
    id: t.id,
    date: t.date,
    account,
    investment: kind === "investment",
    label: name || t.merchant || t.description,
    description: t.description,
    amountCents: t.amountCents,
    categoryId: askedTooLongAgo(t) ? UNCATEGORIZED : t.categoryId,
    source: t.categorySource,
    reviewReason: askedTooLongAgo(t) ? null : t.reviewReason,
    previous: t.previous && {
      ...t.previous,
      account: renamed.get(t.previous.account ?? "") ?? t.previous.account,
    },
    bankCategory: t.bankCategory,
    note: t.note,
    pending: t.status === "pending",
    merchantKey: t.merchantKey,
    splits: (byTxn.get(t.id) ?? []).map(({ s }) => ({
      categoryId: s.categoryId,
      amountCents: s.amountCents,
    })),
  }));
}

export async function loadSpending(month: string) {
  const day = currentDay();
  const months = [-5, -4, -3, -2, -1, 0].map((n) => addMonths(month, n));
  const [txns, list] = await Promise.all([
    loadTxns({ from: `${months[0]}-01`, before: `${addMonths(month, 1)}-01` }),
    loadCategories(),
  ]);
  const kinds = new Map(list.map((c) => [c.id, c.kind]));
  const inMonth = month === day.slice(0, 7);
  const summary = summarize(
    flows(
      txns.map((t) => ({ ...t, categorySource: t.source })),
      kinds,
    ),
    month,
    months,
    inMonth ? Number(day.slice(8)) : daysInMonth(month),
    daysInMonth(addMonths(month, -1)),
  );
  return {
    summary,
    invested: investing(txns, month),
    inMonth,
    txns: txns.filter((t) => t.date.startsWith(month)),
  };
}

/** A month against the monthly targets, and what's usual for setting them. */
export async function loadBudget(month: string) {
  const q = await requireUser();
  const [txns, list, targets] = await Promise.all([
    loadTxns({
      from: `${addMonths(month, -USUAL_MONTHS)}-01`,
      before: `${addMonths(month, 1)}-01`,
    }),
    loadCategories(),
    q.db.select().from(budgets).where(mine(q, budgets)),
  ]);
  const day = currentDay();
  const inMonth = month === day.slice(0, 7);
  const all = flows(
    txns.map((t) => ({ ...t, categorySource: t.source })),
    new Map(list.map((c) => [c.id, c.kind])),
  );
  const past = pastMonths(all, month);
  const usual = (pick: (f: Flow) => number) =>
    usualCents(
      past.map((m) =>
        all
          .filter((f) => f.date.startsWith(m))
          .reduce((n, f) => n + pick(f), 0),
      ),
    );
  const set = new Map(targets.map((t) => [t.categoryId, t.cents]));
  return {
    inMonth,
    budget: budgetFor(
      all,
      set,
      month,
      inMonth ? Number(day.slice(8)) : daysInMonth(month),
    ),
    choices: list.filter(canBudget).map((c) => ({
      id: c.id,
      name: c.name,
      target: set.get(c.id) ?? null,
      usual: usual((f) => (f.categoryId === c.id ? f.spent : 0)),
    })),
    usualIncome: usual((f) => f.earned),
  };
}

export async function loadRecurring() {
  const q = await requireUser();
  const [txns, list, hidden] = await Promise.all([
    loadTxns(),
    loadCategories(),
    q.db.select().from(recurringHidden).where(mine(q, recurringHidden)),
  ]);
  const today = currentDay();
  const kinds = new Map(list.map((c) => [c.id, c.kind]));
  return { today, ...findRecurring(txns, kinds, hidden, today) };
}

/** One year of investing: the year asked for, or the newest with activity. */
export async function loadInvestments(asked: unknown) {
  const [txns, list] = await Promise.all([
    loadTxns({ investment: true }),
    loadBalances(),
  ]);
  if (!txns.length) return null;
  const years = [...new Set(txns.map((t) => t.date.slice(0, 4)))].sort();
  const year = years.find((y) => y === asked) ?? years[years.length - 1];
  const at = years.indexOf(year);
  const now = currentDay().slice(0, 7);
  const held = list.filter((a) => a.kind === "investment");
  return {
    held,
    value: totalNow(held),
    history: totalByDay(held),
    year,
    before: years[at - 1],
    after: years[at + 1],
    current: now.startsWith(year),
    view: investmentYear(
      txns,
      year,
      held.map((a) => a.name),
      now,
    ),
  };
}

/**
 * Income for the year or month asked for. Otherwise this month, or the newest
 * one with transactions.
 */
export async function loadIncome(asked: { month?: unknown; year?: unknown }) {
  const [txns, list] = await Promise.all([loadTxns(), loadCategories()]);
  if (!txns.length) return null;
  const now = currentDay().slice(0, 7);
  // Newest first.
  const newest = txns[0].date.slice(0, 7);
  const oldest = txns[txns.length - 1].date.slice(0, 7);
  const years = [...new Set(txns.map((t) => t.date.slice(0, 4)))].sort();
  const year = years.find((y) => y === asked.year);
  const month =
    isMonth(asked.month) && asked.month <= now
      ? asked.month
      : newest < now
        ? newest
        : now;
  const at = years.indexOf(year ?? "");
  return {
    ...(year
      ? { year, month: null, before: years[at - 1], after: years[at + 1] }
      : {
          year: month.slice(0, 4),
          month,
          before: month > oldest ? addMonths(month, -1) : undefined,
          after: month < now ? addMonths(month, 1) : undefined,
        }),
    now,
    view: incomeFor(
      txns.map((t) => ({ ...t, categorySource: t.source })),
      list,
      year ?? month,
      now,
    ),
  };
}

export async function loadRules() {
  const q = await requireUser();
  return q.db
    .select({
      id: rules.id,
      enabled: rules.enabled,
      conditions: rules.conditions,
      categoryId: rules.categoryId,
    })
    .from(rules)
    .where(mine(q, rules))
    .orderBy(rules.priority);
}

export async function countByCategory() {
  const q = await requireUser();
  const id = shownCategory().as("shown");
  const rows = await q.db
    .select({ id, n: count() })
    .from(transactions)
    .where(mine(q, transactions))
    .groupBy(id);
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function latestMonth(): Promise<string | null> {
  const q = await requireUser();
  const [row] = await q.db
    .select({ date: transactions.date })
    .from(transactions)
    .where(mine(q, transactions))
    .orderBy(desc(transactions.date))
    .limit(1);
  return row?.date.slice(0, 7) ?? null;
}
