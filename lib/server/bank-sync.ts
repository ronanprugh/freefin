import "server-only";
import {
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  max,
  min,
  notInArray,
  sql,
} from "drizzle-orm";
import type { DB } from "@/db";
import {
  accounts,
  balances,
  holdings,
  bankAccounts,
  bankLinks,
  plaidKeys,
  transactions,
  undoLog,
} from "@/db/schema";
import { builtInLogo } from "@/lib/bank-logos";
import { addDays } from "@/lib/dates";
import { fromInvestment, fromTransaction } from "@/lib/import/plaid";
import { positionsOn, valueOf } from "@/lib/holdings";
import { monthsBefore } from "@/lib/net-worth";
import { HISTORY_DAYS, SYNC_RANGES, type SyncRange } from "@/lib/sync-range";
import type { BankProblem, IncomingRow, PlaidEnvironment } from "@/lib/types";
import { sha256 } from "./credentials";
import { commitImport } from "./imports";
import * as plaid from "./plaid";
import { loadPrices } from "./prices";
import { currentDay } from "./review";
import { inTransaction, mine, type Scope } from "./scope";
import { canSync, seal, unseal } from "./secrets";
import { refreshGuesses, UserError } from "./transactions";

type Link = typeof bankLinks.$inferSelect;

const keysOwner = (q: Scope) => `plaid-keys:${q.userId}`;
const linkOwner = (q: Scope, itemId: string) =>
  `bank-link:${q.userId}:${itemId}`;
const tokenOf = (q: Scope, link: Link) =>
  unseal(link.accessToken, linkOwner(q, link.itemId));

const PROBLEMS: Record<BankProblem, string> = {
  "sign-in": "Your bank wants you to sign in again.",
  keys: "Plaid didn't accept your client ID and secret.",
  waiting: "Plaid is still getting your history. Try again in a few minutes.",
  error: "Plaid couldn't do that right now. Try again later.",
};
/** Turns a Plaid failure into something the user can act on. */
async function asking<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof plaid.PlaidError)
      throw new UserError(PROBLEMS[plaid.problemOf(e)]);
    throw e;
  }
}

// The user's own Plaid account

async function findLogin(q: Scope): Promise<plaid.PlaidLogin | null> {
  const [row] = await q.db.select().from(plaidKeys).where(mine(q, plaidKeys));
  if (!row) return null;
  return {
    clientId: row.clientId,
    environment: row.environment,
    secret: unseal(row.secret, keysOwner(q)),
  };
}
async function login(q: Scope): Promise<plaid.PlaidLogin> {
  const found = await findLogin(q);
  if (!found) throw new UserError("Add your Plaid keys first.");
  return found;
}

const linksOf = (q: Scope) =>
  q.db
    .select()
    .from(bankLinks)
    .where(mine(q, bankLinks))
    .orderBy(asc(bankLinks.createdAt));

async function oneLink(q: Scope, id: string): Promise<Link> {
  const [link] = await q.db
    .select()
    .from(bankLinks)
    .where(mine(q, bankLinks, eq(bankLinks.id, id)));
  if (!link) throw new UserError("That bank isn't linked anymore.");
  return link;
}

export async function saveKeys(q: Scope, keys: plaid.PlaidLogin) {
  if (!canSync()) throw new UserError("Bank sync isn't set up on this server.");
  if (keys.environment === "sandbox" && process.env.NODE_ENV === "production")
    throw new UserError("Test banks only work in a local copy of the app.");
  const [old] = await q.db.select().from(plaidKeys).where(mine(q, plaidKeys));
  const moved =
    old &&
    (old.clientId !== keys.clientId || old.environment !== keys.environment);
  // Bank access belongs to the Plaid account that it was granted to.
  if (moved && (await linksOf(q)).length)
    throw new UserError(
      "Your linked banks belong to your current Plaid account. Unlink them before switching to another.",
    );
  await asking(plaid.checkLogin(keys));
  const row = {
    clientId: keys.clientId,
    environment: keys.environment,
    secret: seal(keys.secret, keysOwner(q)),
  };
  await q.db
    .insert(plaidKeys)
    .values({ userId: q.userId, ...row })
    .onConflictDoUpdate({ target: plaidKeys.userId, set: row });
}

export async function removeKeys(q: Scope) {
  if ((await linksOf(q)).length)
    throw new UserError("Unlink your banks before removing your keys.");
  await q.db.delete(plaidKeys).where(mine(q, plaidKeys));
}

// Linking a bank

export async function startLink(
  q: Scope,
  target: { kind: plaid.LinkKind } | { linkId: string },
): Promise<string> {
  const keys = await login(q);
  // Plaid only needs something that tells users apart.
  const who = sha256(`plaid-user:${q.userId}`);
  return asking(
    plaid.createLinkToken(
      keys,
      who,
      "kind" in target
        ? target
        : { accessToken: tokenOf(q, await oneLink(q, target.linkId)) },
    ),
  );
}

async function refreshAccounts(q: Scope, link: Link, keys: plaid.PlaidLogin) {
  const found = await plaid.getAccounts(keys, tokenOf(q, link));
  for (const a of found) {
    const facts = { name: a.name.slice(0, 80), mask: a.mask?.slice(0, 10) };
    await q.db
      .insert(bankAccounts)
      .values({
        id: crypto.randomUUID(),
        userId: q.userId,
        linkId: link.id,
        plaidId: a.account_id,
        investment: ["investment", "brokerage"].includes(a.type),
        ...facts,
      })
      .onConflictDoUpdate({
        target: [bankAccounts.linkId, bankAccounts.plaidId],
        set: facts,
      });
  }
  return found;
}

/** Keeps each imported account's type and today's balance, replacing earlier ones. */
async function saveBalances(
  q: Scope,
  chosen: { accountId: string; plaidId: string }[],
  found: Awaited<ReturnType<typeof plaid.getAccounts>>,
) {
  for (const { accountId, plaidId } of chosen) {
    const a = found.find((f) => f.account_id === plaidId);
    if (!a) continue;
    // Plaid gives what is owed on cards and loans as a positive number.
    const owed = ["credit", "loan"].includes(a.type);
    await q.db
      .update(accounts)
      .set({ owed, subtype: a.subtype ?? null })
      .where(mine(q, accounts, eq(accounts.id, accountId)));
    const current = a.balances?.current;
    // Money is assumed to be US dollars everywhere.
    if (current == null || (a.balances?.iso_currency_code ?? "USD") !== "USD")
      continue;
    const cents = Math.round(current * 100);
    await q.db
      .insert(balances)
      .values({
        userId: q.userId,
        accountId,
        day: currentDay(),
        cents: owed ? 0 - cents : cents,
      })
      .onConflictDoUpdate({
        target: [balances.userId, balances.accountId, balances.day],
        set: { cents: sql`excluded.cents`, estimated: false },
      });
  }
}

/**
 * Replaces what each account holds. Holdings are extra, so a bank that can't
 * give them doesn't fail the sync, and the last ones stay.
 */
async function saveHoldings(
  q: Scope,
  chosen: { accountId: string; plaidId: string }[],
  keys: plaid.PlaidLogin,
  accessToken: string,
) {
  if (!chosen.length) return;
  let found: Awaited<ReturnType<typeof plaid.getHoldings>>;
  try {
    found = await plaid.getHoldings(
      keys,
      accessToken,
      chosen.map((c) => c.plaidId),
    );
  } catch (e) {
    if (!(e instanceof plaid.PlaidError)) throw e;
    console.warn(`Holdings: ${e.message}`);
    return;
  }
  const accountOf = new Map(chosen.map((c) => [c.plaidId, c.accountId]));
  // A bank may list one security in several lots.
  const rows = new Map<string, typeof holdings.$inferInsert>();
  for (const { plaidId, ...h } of found) {
    const accountId = accountOf.get(plaidId);
    if (!accountId) continue;
    const key = `${accountId}|${h.securityId}`;
    const lot = rows.get(key);
    rows.set(key, {
      ...h,
      userId: q.userId,
      accountId,
      day: currentDay(),
      quantity: h.quantity + (lot?.quantity ?? 0),
      cents: h.cents + (lot?.cents ?? 0),
      costCents: !lot
        ? h.costCents
        : h.costCents === null || lot.costCents == null
          ? null
          : h.costCents + lot.costCents,
    });
  }
  await inTransaction(q, async (tx) => {
    await tx.db.delete(holdings).where(
      mine(
        tx,
        holdings,
        inArray(
          holdings.accountId,
          chosen.map((c) => c.accountId),
        ),
      ),
    );
    if (rows.size) await tx.db.insert(holdings).values([...rows.values()]);
  });
}

/**
 * What an investment account was worth on each day, from its shares and past
 * prices. Null when the bank or the price source doesn't give enough.
 */
async function valuesOn(
  days: string[],
  known: { day: string; cents: number },
  keys: plaid.PlaidLogin,
  accessToken: string,
  plaidId: string,
) {
  if (!days.length) return null;
  try {
    const {
      securities,
      holdings: owned,
      trades,
    } = await plaid.getShares(keys, {
      accessToken,
      accountIds: [plaidId],
      from: days[0],
      to: known.day,
    });
    const positions = positionsOn(days, known, securities, owned, trades);
    if (!positions) {
      console.warn("Past value: the trades don't explain the shares held.");
      return null;
    }
    const held = new Set(positions.flatMap((p) => [...p.shares.keys()]));
    const tickers = new Set(
      securities.flatMap((s) => (held.has(s.id) && s.ticker) || []),
    );
    const prices = await loadPrices([...tickers], days[0], known.day);
    if (held.size && !prices.size) {
      console.warn("Past value: no past prices.");
      return null;
    }
    return valueOf(positions, securities, owned, trades, prices, known.day);
  } catch (e) {
    if (!(e instanceof plaid.PlaidError)) throw e;
    console.warn(`Past value: ${e.message}`);
    return null;
  }
}

/**
 * Works out an account's balance on the first of each month before syncing
 * began, and keeps it. Done once, and again while older transactions can still
 * arrive, so that opening a page never has to.
 */
async function saveHistory(
  q: Scope,
  account: { id: string; investment: boolean; since: string },
  again: boolean,
  values: (
    days: string[],
    known: { day: string; cents: number },
  ) => ReturnType<typeof valuesOn>,
) {
  const kept = await q.db
    .select()
    .from(balances)
    .where(mine(q, balances, eq(balances.accountId, account.id)))
    .orderBy(desc(balances.day));
  const real = kept.filter((b) => !b.estimated);
  // It has to match the transactions that were just read.
  if (real[0]?.day !== currentDay()) return;
  const priced = kept.some((b) => b.priced);
  // Before the first transaction anywhere, there is nothing to work from.
  const [{ oldest }] = await q.db
    .select({ oldest: min(transactions.date) })
    .from(transactions)
    .where(mine(q, transactions));
  const known = oldest ? `${oldest.slice(0, 7)}-01` : currentDay();
  const start = account.since > known ? account.since : known;
  const complete =
    kept.some((b) => b.estimated && b.day < addDays(start, 32)) &&
    (priced || !account.investment);
  if (!again && complete) return;
  const txns = await q.db
    .select({
      date: transactions.date,
      amountCents: transactions.amountCents,
      categoryId: transactions.categoryId,
      reviewReason: transactions.reviewReason,
    })
    .from(transactions)
    .where(
      mine(
        q,
        transactions,
        eq(transactions.accountId, account.id),
        // The bank's balance doesn't include these yet.
        eq(transactions.status, "posted"),
      ),
    )
    .orderBy(asc(transactions.date));
  const from = [start, txns[0]?.date ?? start].sort()[0];
  const moves = monthsBefore(
    real[0],
    from,
    real[real.length - 1].day,
    account.investment,
    // The bank no longer has the missing ones.
    txns.filter((t) => t.reviewReason !== "missing"),
  );
  const worth = account.investment
    ? await values(
        moves.map((m) => m.day),
        real[0],
      )
    : null;
  // Better ones from an earlier sync stay if prices can't be read today.
  if (!worth && priced) return;
  const marks = worth ?? moves;
  await inTransaction(q, async (tx) => {
    await tx.db
      .delete(balances)
      .where(
        mine(
          tx,
          balances,
          eq(balances.accountId, account.id),
          eq(balances.estimated, true),
        ),
      );
    if (marks.length)
      await tx.db.insert(balances).values(
        marks.map((m) => ({
          ...m,
          userId: tx.userId,
          accountId: account.id,
          estimated: true,
          priced: worth !== null,
        })),
      );
  });
}

/** Only decoration, so a failure never gets in the way. */
async function saveLogo(q: Scope, link: Link, keys: plaid.PlaidLogin) {
  if (link.logo) return;
  try {
    const logo = await plaid.getLogo(keys, tokenOf(q, link));
    if (logo)
      await q.db
        .update(bankLinks)
        .set({ logo })
        .where(mine(q, bankLinks, eq(bankLinks.id, link.id)));
  } catch (e) {
    if (!(e instanceof plaid.PlaidError)) throw e;
  }
}

export async function finishLink(
  q: Scope,
  publicToken: string,
  name: string,
): Promise<string> {
  const keys = await login(q);
  const { access_token, item_id } = await asking(
    plaid.exchangePublicToken(keys, publicToken),
  );
  // Saved before anything else can fail: Plaid never shows this token again,
  // and the connection counts against the user's limit either way.
  const [link] = await q.db
    .insert(bankLinks)
    .values({
      id: crypto.randomUUID(),
      userId: q.userId,
      itemId: item_id,
      name,
      accessToken: seal(access_token, linkOwner(q, item_id)),
    })
    .returning();
  await asking(refreshAccounts(q, link, keys));
  await saveLogo(q, link, keys);
  return link.id;
}

/**
 * After the user has been through the bank's window again, to sign in or to
 * change which accounts are shared.
 */
export async function reconnect(q: Scope, linkId: string) {
  const link = await oneLink(q, linkId);
  const found = await asking(refreshAccounts(q, link, await login(q)));
  await q.db.delete(bankAccounts).where(
    mine(
      q,
      bankAccounts,
      eq(bankAccounts.linkId, linkId),
      notInArray(
        bankAccounts.plaidId,
        found.map((a) => a.account_id),
      ),
    ),
  );
  await q.db
    .update(bankLinks)
    .set({ problem: null })
    .where(mine(q, bankLinks, eq(bankLinks.id, linkId)));
  // Whether the user still has to say if any account should be imported.
  const [open] = await q.db
    .select({ id: bankAccounts.id })
    .from(bankAccounts)
    .where(
      mine(
        q,
        bankAccounts,
        eq(bankAccounts.linkId, linkId),
        isNull(bankAccounts.accountId),
        eq(bankAccounts.skipped, false),
      ),
    )
    .limit(1);
  return Boolean(open);
}

export interface AccountChoice {
  id: string;
  /** False leaves the account out. */
  include: boolean;
  since: string;
}

type Own = Pick<
  typeof accounts.$inferSelect,
  "id" | "name" | "nickname" | "bank" | "mask"
>;
type AtBank = Pick<
  typeof bankAccounts.$inferSelect,
  "name" | "mask" | "accountId"
>;

/**
 * The account here that this one filled before it was unlinked or left out.
 * Plaid's own ids change with every link. Uploaded accounts never match.
 */
function earlierAccount<T extends Own>(
  own: T[],
  bank: string,
  a: AtBank,
  taken: ReadonlySet<string | null>,
): T | undefined {
  const found = own.filter(
    (o) =>
      o.bank === bank &&
      !taken.has(o.id) &&
      (a.mask ? o.mask === a.mask : !o.mask && o.name === a.name),
  );
  return found.length > 1 ? found.find((o) => o.name === a.name) : found[0];
}

export async function chooseAccounts(
  q: Scope,
  linkId: string,
  choices: AccountChoice[],
) {
  await inTransaction(q, async (tx) => {
    const link = await oneLink(tx, linkId);
    const own = await tx.db.select().from(accounts).where(mine(tx, accounts));
    const linked = await tx.db
      .select()
      .from(bankAccounts)
      .where(mine(tx, bankAccounts));
    const here = new Map(
      linked.filter((a) => a.linkId === linkId).map((a) => [a.id, a]),
    );
    const taken = new Set(linked.map((a) => a.accountId));
    const names = new Set(
      own.flatMap((a) =>
        [a.name, a.nickname].flatMap((n) => (n ? [n.toLowerCase()] : [])),
      ),
    );

    const create = async (a: typeof bankAccounts.$inferSelect) => {
      const base = a.mask ? `${a.name} ${a.mask}` : a.name;
      let name = names.has(a.name.toLowerCase()) ? base : a.name;
      for (let n = 2; names.has(name.toLowerCase()); n++)
        name = `${base} (${n})`;
      names.add(name.toLowerCase());
      const id = crypto.randomUUID();
      await tx.db.insert(accounts).values({
        id,
        userId: tx.userId,
        name,
        bank: link.name,
        mask: a.mask,
        kind: a.investment ? "investment" : "bank",
      });
      return id;
    };

    for (const c of choices) {
      const a = here.get(c.id);
      if (!a) throw new UserError("That account isn't linked anymore.");
      const accountId = !c.include
        ? null
        : (a.accountId ??
          earlierAccount(own, link.name, a, taken)?.id ??
          (await create(a)));
      taken.add(accountId);
      const same = accountId === a.accountId && c.since === a.since;
      await tx.db
        .update(bankAccounts)
        .set({
          accountId,
          skipped: !c.include,
          since: c.include ? c.since : null,
          chosenAt: same ? a.chosenAt : new Date(),
        })
        .where(mine(tx, bankAccounts, eq(bankAccounts.id, a.id)));
    }
  });
}

/**
 * Ends Plaid's access, then forgets the bank. With `erase`, its accounts and
 * their transactions go too. Returns how many transactions were deleted.
 */
export async function unlink(
  q: Scope,
  linkId: string,
  erase = false,
): Promise<number> {
  const link = await oneLink(q, linkId);
  await asking(plaid.removeItem(await login(q), tokenOf(q, link)));
  return inTransaction(q, async (tx) => {
    const own = await tx.db.select().from(accounts).where(mine(tx, accounts));
    const linked = await tx.db
      .select()
      .from(bankAccounts)
      .where(mine(tx, bankAccounts));
    const taken = new Set(linked.map((a) => a.accountId));
    // Includes accounts that were imported once and left out later.
    const ids = linked
      .filter((a) => a.linkId === linkId)
      .flatMap(
        (a) =>
          a.accountId ?? earlierAccount(own, link.name, a, taken)?.id ?? [],
      );
    await tx.db
      .delete(bankLinks)
      .where(mine(tx, bankLinks, eq(bankLinks.id, linkId)));
    if (!erase || !ids.length) return 0;
    const gone = await tx.db
      .delete(transactions)
      .where(mine(tx, transactions, inArray(transactions.accountId, ids)))
      .returning({ id: transactions.id });
    await tx.db
      .delete(accounts)
      .where(mine(tx, accounts, inArray(accounts.id, ids)));
    // Undo steps may name what is gone, and transfers may have lost a side.
    await tx.db.delete(undoLog).where(mine(tx, undoLog));
    await refreshGuesses(tx);
    return gone.length;
  });
}

/** Ends access to every bank. Returns the ones Plaid didn't confirm. */
export async function endAllAccess(q: Scope): Promise<string[]> {
  const failed: string[] = [];
  for (const link of await linksOf(q))
    try {
      await plaid.removeItem(await login(q), tokenOf(q, link));
    } catch {
      failed.push(link.name);
    }
  return failed;
}

// Syncing

/** Banks revise recent transactions, so each sync looks back this far. */
const LOOK_BACK_DAYS = 30;
/** Plaid can deliver older history for days after linking. */
const SETTLING_DAYS = 7;
const DAY_MS = 86_400_000;
/** Linking again overlaps what's here, so late charges aren't missed. */
const OVERLAP_DAYS = 7;

export interface SyncResult {
  added: number;
  changed: number;
  missing: number;
}

/** Brings in one bank's transactions. Throws after noting any problem. */
export async function syncLink(
  q: Scope,
  linkId: string,
  range?: SyncRange,
): Promise<SyncResult> {
  const link = await oneLink(q, linkId);
  const total: SyncResult = { added: 0, changed: 0, missing: 0 };
  const chosen = await q.db
    .select({
      bank: bankAccounts,
      id: accounts.id,
      name: accounts.name,
      kind: accounts.kind,
    })
    .from(bankAccounts)
    .innerJoin(accounts, eq(accounts.id, bankAccounts.accountId))
    .where(mine(q, bankAccounts, eq(bankAccounts.linkId, linkId)));
  if (!chosen.length) return total;

  const now = new Date();
  const lookBack = link.syncedAt
    ? addDays(currentDay(link.syncedAt), -LOOK_BACK_DAYS)
    : null;
  const settling = (chosenAt: Date | null) =>
    !chosenAt || now.getTime() - chosenAt.getTime() < SETTLING_DAYS * DAY_MS;
  const asked = range && addDays(currentDay(now), -SYNC_RANGES[range].days);
  // Only all time goes past the start dates, and it moves them back.
  const sinceOf = ({ since }: { since: string | null }) =>
    range === "all" && asked! < since! ? asked! : since!;
  const from = new Map(
    chosen.map(({ bank }) => {
      const since = sinceOf(bank);
      const unread =
        !link.syncedAt || !bank.chosenAt || bank.chosenAt > link.syncedAt;
      if (!lookBack || unread || (!asked && settling(bank.chosenAt)))
        return [bank.plaidId, since];
      // Reaches the last sync even when less was asked for, to leave no gap.
      const start = asked && asked < lookBack ? asked : lookBack;
      return [bank.plaidId, start < since ? since : start];
    }),
  );
  const names = new Map(chosen.map((c) => [c.bank.plaidId, c.name]));

  const rows: IncomingRow[] = [];
  let failure: unknown = null;
  let shared = new Set<string>();
  try {
    // Also picks up accounts that were shared since the last time.
    const keys = await login(q);
    const found = await refreshAccounts(q, link, keys);
    await saveLogo(q, link, keys);
    shared = new Set(found.map((a) => a.account_id));
    await saveBalances(
      q,
      chosen.map((c) => ({ accountId: c.id, plaidId: c.bank.plaidId })),
      found,
    );
    await saveHoldings(
      q,
      chosen
        .filter((c) => c.bank.investment && shared.has(c.bank.plaidId))
        .map((c) => ({ accountId: c.id, plaidId: c.bank.plaidId })),
      keys,
      tokenOf(q, link),
    );
    if (chosen.some((c) => !shared.has(c.bank.plaidId)))
      failure = new plaid.PlaidError("ACCESS_NOT_GRANTED");
  } catch (e) {
    failure = e;
  }
  for (const investment of [false, true]) {
    const ids = chosen
      .filter(
        (c) => c.bank.investment === investment && shared.has(c.bank.plaidId),
      )
      .map((c) => c.bank.plaidId);
    if (!ids.length) continue;
    try {
      const keys = await login(q);
      const request = {
        accessToken: tokenOf(q, link),
        accountIds: ids,
        from: ids.map((id) => from.get(id)!).sort()[0],
        to: currentDay(now),
      };
      const found = investment
        ? (await plaid.getInvestments(keys, request)).map((t) => ({
            id: t.account_id,
            row: fromInvestment(t, names.get(t.account_id) ?? ""),
          }))
        : (await plaid.getTransactions(keys, request)).map((t) => ({
            id: t.account_id,
            row: fromTransaction(t, names.get(t.account_id) ?? ""),
          }));
      // A purchase from before the start can post after it.
      for (const { id, row } of found)
        if (row.account && row.date >= from.get(id)!) rows.push(row);
    } catch (e) {
      failure ??= e;
    }
  }

  if (rows.length) {
    const r = await commitImport(q, {
      fileName: `${link.name} sync`,
      rows,
      digest: null,
      differentRows: [],
      flagMissing: true,
    });
    total.added = r.added;
    total.changed = r.changed;
    total.missing = r.missing;
  }
  if (!failure) {
    for (const { bank } of chosen)
      if (sinceOf(bank) !== bank.since)
        await q.db
          .update(bankAccounts)
          .set({ since: sinceOf(bank) })
          .where(mine(q, bankAccounts, eq(bankAccounts.id, bank.id)));
    const keys = await login(q);
    for (const { id, kind, bank } of chosen)
      await saveHistory(
        q,
        { id, investment: kind === "investment", since: sinceOf(bank) },
        settling(bank.chosenAt),
        (days, known) =>
          valuesOn(days, known, keys, tokenOf(q, link), bank.plaidId),
      );
  }
  await q.db
    .update(bankLinks)
    .set(
      failure
        ? { problem: plaid.problemOf(failure) }
        : { problem: null, syncedAt: now },
    )
    .where(mine(q, bankLinks, eq(bankLinks.id, linkId)));
  if (failure) {
    if (failure instanceof plaid.PlaidError)
      throw new UserError(PROBLEMS[plaid.problemOf(failure)]);
    throw failure;
  }
  return total;
}

/**
 * The daily job. It has no signed-in user, so this is the one place that looks
 * across users, and only to find whose banks to sync.
 */
export async function syncEveryone(db: DB) {
  const all = await db
    .select({ id: bankLinks.id, userId: bankLinks.userId })
    .from(bankLinks)
    .orderBy(asc(bankLinks.syncedAt));
  let failed = 0;
  for (const link of all)
    try {
      await syncLink({ db, userId: link.userId }, link.id);
    } catch (e) {
      failed++;
      // Bank details could be in the message, so only the type is logged.
      console.error("Sync failed:", e instanceof Error ? e.name : "unknown");
    }
  return { synced: all.length - failed, failed };
}

// For the settings screen. Nothing secret leaves here.

export interface BanksView {
  ready: boolean;
  sandboxAllowed: boolean;
  keys: { clientIdEnd: string; environment: PlaidEnvironment } | null;
  links: {
    id: string;
    name: string;
    hasLogo: boolean;
    problem: string | null;
    needsSignIn: boolean;
    synced: string | null;
    accounts: {
      id: string;
      name: string;
      mask: string | null;
      nickname: string | null;
      /** Imported here, left out, or not decided yet. */
      state: "in" | "out" | "new";
      /** The start date, or a sensible one to suggest. */
      since: string;
      count: number;
    }[];
  }[];
  today: string;
}

export async function loadBanks(q: Scope): Promise<BanksView> {
  const [[keys], links, linked, own] = await Promise.all([
    q.db.select().from(plaidKeys).where(mine(q, plaidKeys)),
    linksOf(q),
    q.db
      .select()
      .from(bankAccounts)
      .where(mine(q, bankAccounts))
      .orderBy(asc(bankAccounts.name)),
    q.db
      .select({
        id: accounts.id,
        name: accounts.name,
        nickname: accounts.nickname,
        bank: accounts.bank,
        mask: accounts.mask,
        latest: max(transactions.date),
        count: count(transactions.id),
      })
      .from(accounts)
      .leftJoin(transactions, eq(transactions.accountId, accounts.id))
      .where(mine(q, accounts))
      .groupBy(accounts.id),
  ]);
  const today = currentDay();
  const taken = new Set(linked.map((a) => a.accountId));
  // New accounts go back as far as Plaid does.
  const first = addDays(today, -HISTORY_DAYS);
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.APP_TIMEZONE || "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return {
    ready: canSync(),
    sandboxAllowed: process.env.NODE_ENV !== "production",
    keys: keys
      ? {
          clientIdEnd: keys.clientId.slice(-4),
          environment: keys.environment,
        }
      : null,
    links: links.map((l) => ({
      id: l.id,
      name: l.name,
      hasLogo: Boolean(l.logo ?? builtInLogo(l.name)),
      problem: l.problem && PROBLEMS[l.problem],
      needsSignIn: l.problem === "sign-in",
      synced: l.syncedAt && when.format(l.syncedAt),
      accounts: linked
        .filter((a) => a.linkId === l.id)
        .map((a) => {
          const here = a.accountId
            ? own.find((o) => o.id === a.accountId)
            : earlierAccount(own, l.name, a, taken);
          return {
            id: a.id,
            name: a.name,
            mask: a.mask,
            nickname: here?.nickname ?? null,
            state: a.accountId ? "in" : a.skipped ? "out" : "new",
            since:
              a.since ??
              (here?.latest ? addDays(here.latest, -OVERLAP_DAYS) : first),
            count: here?.count ?? 0,
          };
        }),
    })),
    today,
  };
}
