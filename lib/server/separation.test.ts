/** Two users share the database, and neither can see or change the other's. */
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import * as t from "@/db/schema";
import { guessMapping, readCsv, toRows } from "@/lib/import/csv";
import { OWNER_ID } from "./credentials";
import { commitImport, previewImport } from "./imports";
import type { Scope } from "./scope";
import * as store from "./transactions";

const file = readCsv(readFileSync("samples/1-first-upload.csv", "utf8"));
const { rows } = toRows(file, guessMapping(file), "");

let db: DB;
let a: Scope;
let b: Scope;
const upload = async (q: Scope) =>
  commitImport(q, {
    fileName: "x.csv",
    rows,
    digest: (await previewImport(q, rows)).digest,
    differentRows: [],
    flagMissing: true,
  });
const tables = {
  accounts: t.accounts,
  balances: t.balances,
  holdings: t.holdings,
  categories: t.categories,
  budgets: t.budgets,
  rules: t.rules,
  transactions: t.transactions,
  splits: t.splits,
  merchantNames: t.merchantNames,
  recurringHidden: t.recurringHidden,
  csvProfiles: t.csvProfiles,
  uploads: t.uploads,
  plaidKeys: t.plaidKeys,
  bankLinks: t.bankLinks,
  bankAccounts: t.bankAccounts,
  apiKeys: t.apiKeys,
  undoLog: t.undoLog,
};
/** Everything a user owns, in a stable order. */
const everything = async (q: Scope) => {
  const out: Record<string, string[]> = {};
  for (const [name, table] of Object.entries(tables))
    out[name] = (
      await db.select().from(table).where(eq(table.userId, q.userId))
    )
      .map((row) => JSON.stringify(row))
      .sort();
  return out;
};
const find = async (q: Scope, merchant: string) =>
  (
    await db
      .select()
      .from(t.transactions)
      .where(eq(t.transactions.userId, q.userId))
  ).find((row) => row.merchant === merchant)!;

beforeAll(async () => {
  db = await openEmbedded();
  a = { db, userId: OWNER_ID };
  b = { db, userId: "other" };
  await db.insert(t.users).values({ id: b.userId, username: "alex" });
  const starters = await db.select().from(t.categories);
  await db
    .insert(t.categories)
    .values(starters.map((c) => ({ ...c, userId: b.userId })));
  for (const q of [a, b]) {
    // The same bank IDs and account names must not collide.
    expect((await upload(q)).added).toBe(rows.length);
    const [{ userId }] = await db
      .insert(t.plaidKeys)
      .values({
        userId: q.userId,
        clientId: "c",
        secret: "s",
        environment: "production",
      })
      .returning();
    const linkId = `link-${userId}`;
    await db
      .insert(t.bankLinks)
      .values({ id: linkId, userId, itemId: "i", name: "B", accessToken: "x" });
    await db.insert(t.bankAccounts).values({
      id: `bank-${userId}`,
      userId,
      linkId,
      plaidId: "p",
      name: "Checking",
      investment: false,
    });
    const parcel = await find(q, "Parcel Supply");
    await db.insert(t.balances).values({
      userId,
      accountId: parcel.accountId,
      day: "2026-12-01",
      cents: 100,
    });
    await db.insert(t.apiKeys).values({
      id: `key-${userId}`,
      userId,
      keyHash: `hash-${userId}`,
      name: "Sample",
      access: "read",
    });
    await db.insert(t.holdings).values({
      userId,
      accountId: parcel.accountId,
      securityId: "fund",
      name: "Sample Fund",
      quantity: 1,
      price: 1,
      cents: 100,
      day: "2026-12-01",
    });
    await store.saveRule(q, {
      conditions: { text: "coffee" },
      categoryId: "gifts",
    });
    await store.saveBudget(q, [
      { categoryId: "dining", cents: 100_00 },
      { categoryId: "travel", cents: 50_00 },
    ]);
    await store.renameMerchant(q, parcel.id, "Parcel");
    await store.hideRecurring(q, {
      merchantKey: parcel.merchantKey,
      period: "month",
      cents: 100,
    });
    await store.saveSplits(q, parcel.id, [
      { categoryId: "gifts", amountCents: -100 },
      { categoryId: "other", amountCents: parcel.amountCents + 100 },
    ]);
    await db.insert(t.csvProfiles).values({
      userId: q.userId,
      signature: "s",
      mapping: guessMapping(file),
    });
  }
}, 60_000);

it("ignores another user's ids in every change", async () => {
  const before = await everything(a);
  for (const list of Object.values(before)) expect(list).not.toHaveLength(0);
  const theirs = await find(a, "Parcel Supply");
  const [rule] = await db
    .select()
    .from(t.rules)
    .where(eq(t.rules.userId, a.userId));
  const gone = /no longer exists/;

  expect(await store.setCategory(b, [theirs.id], "travel")).toEqual({
    updated: 0,
    skipped: 0,
  });
  await expect(
    store.setCategoryForMerchant(b, theirs.id, "travel"),
  ).rejects.toThrow(gone);
  await expect(store.saveSplits(b, theirs.id, [])).rejects.toThrow(gone);
  await expect(store.saveNote(b, theirs.id, "x")).rejects.toThrow(gone);
  await expect(store.renameMerchant(b, theirs.id, "x")).rejects.toThrow(gone);
  await expect(store.acceptReview(b, theirs.id)).rejects.toThrow(gone);
  await expect(store.restorePrevious(b, theirs.id)).rejects.toThrow(gone);
  await expect(store.deleteMissing(b, theirs.id)).rejects.toThrow();
  await store.saveRule(b, {
    id: rule.id,
    conditions: { text: "x" },
    categoryId: "travel",
  });
  await store.setRuleEnabled(b, rule.id, false);
  await store.saveBudget(b, [
    { categoryId: "dining", cents: 1 },
    { categoryId: "travel", cents: null },
  ]);
  await store.showRecurring(b, {
    merchantKey: theirs.merchantKey,
    period: "month",
  });
  await store.moveRule(b, rule.id, 1);
  await store.deleteRule(b, rule.id);
  await store.setAccountKind(b, theirs.accountId, "investment");
  await expect(store.setNickname(b, theirs.accountId, "Mine")).rejects.toThrow(
    /doesn't exist/,
  );
  expect(await everything(a)).toEqual(before);
});

it("keeps wide changes to one user", async () => {
  const before = await everything(a);
  expect((await store.previewRule(b, { text: "venmo" })).matches).toBe(6);
  await store.saveRule(b, {
    conditions: { text: "noodle" },
    categoryId: "travel",
  });
  await store.renameMerchant(b, (await find(b, "Parcel Supply")).id, "Mine");
  while (await store.undoLast(b));
  await upload(b);
  await store.renameCategory(b, "travel", "Trips");
  await store.mergeCategory(b, "dining", "groceries");
  await store.deleteEverything(b);
  expect(await everything(a)).toEqual(before);
  const left = await everything(b);
  expect(left.transactions).toHaveLength(0);
  expect(left.splits).toHaveLength(0);
  expect(left.budgets).toHaveLength(0);
  expect(left.categories).not.toHaveLength(0);
});

it("has the database refuse links between users", async () => {
  const [account] = await db
    .select()
    .from(t.accounts)
    .where(eq(t.accounts.userId, a.userId));
  await expect(
    db.insert(t.transactions).values({
      id: "x",
      userId: b.userId,
      accountId: account.id,
      date: "2026-12-01",
      amountCents: -1,
      description: "x",
      merchantKey: "x",
      categoryId: "other",
      categorySource: "none",
    }),
  ).rejects.toThrow();
});
