import { daysApart } from "@/lib/dates";
import { merchantKey, similarity } from "@/lib/merchant";
import type { IncomingRow, TxnStatus } from "@/lib/types";

export interface ExistingTxn {
  id: string;
  account: string;
  externalId: string | null;
  date: string;
  amountCents: number;
  description: string;
  merchant: string | null;
  merchantKey: string;
  bankCategory: string | null;
  status: TxnStatus;
  missing: boolean;
}

export interface Match {
  id: string;
  row: number;
}

export interface ImportPlan {
  /** Row numbers of new transactions. */
  added: number[];
  /** Same transaction, nothing the owner cares about differs. */
  same: Match[];
  /** Definitely the same transaction, with a new amount, merchant or account. */
  changed: Match[];
  /** Probably a changed transaction. The owner decides. */
  possible: Match[];
  /** Inside the file's dates for its account, but not in the file. */
  missing: string[];
}

/** A pending charge usually posts within this many days. */
const WINDOW_DAYS = 5;

export const rowKey = (r: Pick<IncomingRow, "merchant" | "description">) =>
  merchantKey(r.merchant || r.description);

const exactKey = (r: {
  account: string;
  date: string;
  amountCents: number;
  description: string;
}) => JSON.stringify([r.account, r.date, r.amountCents, r.description.trim()]);

const looseKey = (r: {
  account: string;
  date: string;
  amountCents: number;
  key: string;
}) => JSON.stringify([r.account, r.date, r.amountCents, r.key]);

/** Tells whether the file should have contained a transaction. */
export function coverage(rows: IncomingRow[]) {
  const covered = new Map<string, { from: string; to: string }>();
  for (const r of rows) {
    const c = covered.get(r.account);
    if (!c) covered.set(r.account, { from: r.date, to: r.date });
    else {
      if (r.date < c.from) c.from = r.date;
      if (r.date > c.to) c.to = r.date;
    }
  }
  return (t: { account: string; date: string }) => {
    const c = covered.get(t.account);
    return Boolean(c && t.date >= c.from && t.date <= c.to);
  };
}

/**
 * Compares an upload with what is stored. Passes run from certain to
 * uncertain, and each row or transaction is used at most once, so identical
 * charges are paired one to one rather than merged.
 */
export function planImport(
  existing: ExistingTxn[],
  rows: IncomingRow[],
): ImportPlan {
  const plan: ImportPlan = {
    added: [],
    same: [],
    changed: [],
    possible: [],
    missing: [],
  };
  const covers = coverage(rows);
  const oldLeft = new Map(existing.map((t) => [t.id, t]));
  const newLeft = new Map(rows.map((r, i) => [i, { ...r, key: rowKey(r) }]));

  const take = (
    list: "same" | "changed" | "possible",
    id: string,
    row: number,
  ) => {
    plan[list].push({ id, row });
    oldLeft.delete(id);
    newLeft.delete(row);
  };

  // 1. The bank's own transaction ID.
  const byExternal = new Map(
    existing.flatMap((t) => (t.externalId ? [[t.externalId, t]] : [])),
  );
  for (const idOf of [
    (r: IncomingRow) => r.externalId,
    (r: IncomingRow) => r.pendingId,
  ])
    for (const [i, r] of [...newLeft]) {
      const t = byExternal.get(idOf(r) ?? "");
      if (!t || !oldLeft.has(t.id)) continue;
      const differs =
        t.amountCents !== r.amountCents ||
        t.merchantKey !== r.key ||
        t.account !== r.account;
      take(differs ? "changed" : "same", t.id, i);
    }

  // 2. Same day and amount: by exact text, then by cleaned-up merchant.
  // Exact goes first so that, say, two checks on one day don't swap places.
  const pairBy = (
    ofOld: (t: ExistingTxn) => string,
    ofNew: (r: IncomingRow & { key: string }) => string,
  ) => {
    const buckets = new Map<string, string[]>();
    for (const t of oldLeft.values()) {
      const k = ofOld(t);
      buckets.set(k, [...(buckets.get(k) ?? []), t.id]);
    }
    for (const [i, r] of [...newLeft]) {
      const id = buckets.get(ofNew(r))?.shift();
      if (id) take("same", id, i);
    }
  };
  pairBy(exactKey, exactKey);
  pairBy((t) => looseKey({ ...t, key: t.merchantKey }), looseKey);

  // 3. Near matches, best first. `kind` 0 only moved date, so it is the same
  // transaction posting later; 1 and 2 need the owner to confirm.
  const candidates: { id: string; row: number; kind: number; days: number }[] =
    [];
  // A posted charge from before the file starts is simply not in it. Without
  // this check, Monday's coffee would be taken for Friday's.
  const eligible = [...oldLeft.values()].filter(
    (t) => t.status === "pending" || covers(t),
  );
  const oldByAccount = Map.groupBy(eligible, (t) => t.account);
  for (const [i, r] of newLeft) {
    for (const t of oldByAccount.get(r.account) ?? []) {
      const days = daysApart(t.date, r.date);
      if (days > WINDOW_DAYS) continue;
      if (Math.sign(t.amountCents) !== Math.sign(r.amountCents)) continue;
      const sameAmount = t.amountCents === r.amountCents;
      const sameMerchant = t.merchantKey === r.key;
      const kind =
        sameAmount && sameMerchant
          ? 0
          : sameMerchant
            ? 1
            : sameAmount && similarity(t.merchantKey, r.key) >= 0.5
              ? 2
              : null;
      if (kind !== null) candidates.push({ id: t.id, row: i, kind, days });
    }
  }
  candidates.sort(
    (a, b) =>
      a.kind - b.kind ||
      a.days - b.days ||
      a.row - b.row ||
      (a.id < b.id ? -1 : 1),
  );
  for (const c of candidates) {
    if (!oldLeft.has(c.id) || !newLeft.has(c.row)) continue;
    take(c.kind === 0 ? "same" : "possible", c.id, c.row);
  }

  // 4. Whatever is left is new, or missing from the dates the file covers.
  plan.added = [...newLeft.keys()];
  for (const t of oldLeft.values()) if (covers(t)) plan.missing.push(t.id);
  return plan;
}

/**
 * For a bank sync, where only a new amount or account is a change. Banks and
 * Plaid reword the same charge all the time ("Venmo", then "VENMO PAYMENT 1").
 */
export function ignoreRewording(
  plan: ImportPlan,
  isReworded: (m: Match) => boolean,
): ImportPlan {
  const both = [...plan.changed, ...plan.possible];
  return {
    ...plan,
    same: [...plan.same, ...both.filter(isReworded)],
    changed: both.filter((m) => !isReworded(m)),
    possible: [],
  };
}

/**
 * Applies the owner's answers to the possible changes. Anything they call
 * different becomes a new row plus, if the file covers it, a missing one.
 */
export function resolvePlan(
  plan: ImportPlan,
  differentRows: ReadonlySet<number>,
  covers: (id: string) => boolean,
): ImportPlan {
  const different = plan.possible.filter((m) => differentRows.has(m.row));
  return {
    same: plan.same,
    changed: [
      ...plan.changed,
      ...plan.possible.filter((m) => !differentRows.has(m.row)),
    ],
    possible: [],
    added: [...plan.added, ...different.map((m) => m.row)],
    missing: [
      ...plan.missing,
      ...different.map((m) => m.id).filter((id) => covers(id)),
    ],
  };
}
