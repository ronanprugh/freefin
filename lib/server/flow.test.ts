/** Whole uploads and corrections against a throwaway database. */
import { readFileSync } from "node:fs";
import { count, eq, sql } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import { budgets, rules, splits, transactions } from "@/db/schema";
import { guessMapping, readCsv, toRows } from "@/lib/import/csv";
import type { IncomingRow } from "@/lib/types";
import { OWNER_ID } from "./credentials";
import { commitImport, previewImport, StalePreviewError } from "./imports";
import { askedTooLongAgo, inReview, shownCategory } from "./review";
import type { Scope } from "./scope";
import * as store from "./transactions";

const sample = (name: string) => {
  const table = readCsv(readFileSync(`samples/${name}.csv`, "utf8"));
  const out = toRows(table, guessMapping(table), "");
  expect(out.problems).toEqual([]);
  return out.rows;
};
const first = sample("1-first-upload");
const later = sample("2-later-upload");

let db: DB;
let q: Scope;
const upload = async (rows: IncomingRow[], over = {}) => {
  const { digest } = await previewImport(q, rows);
  return commitImport(q, {
    fileName: "x.csv",
    rows,
    digest,
    differentRows: [],
    flagMissing: true,
    ...over,
  });
};
const find = async (label: string) =>
  (
    await db.select().from(transactions).where(eq(transactions.merchant, label))
  ).sort((a, b) => (a.date < b.date ? 1 : -1));
const latest = async (label: string) => (await find(label))[0];

// The day of the later sample, so Review's one-month limit is predictable.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:00:00Z") });
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  db = await openEmbedded();
  q = { db, userId: OWNER_ID };
  await upload(first);
}, 30_000);

it("adds nothing when the same file is uploaded twice", async () => {
  expect(await upload(first)).toEqual({
    added: 0,
    changed: 0,
    unchanged: first.length,
    missing: 0,
  });
});

it("keeps corrections, resets changed ones, and flags missing ones", async () => {
  const basket = await latest("Green Basket Market");
  const parcel = await latest("Parcel Supply");
  const books = await latest("Harbor Books");
  await store.saveSplits(q, basket.id, [
    { categoryId: "groceries", amountCents: basket.amountCents + 500 },
    { categoryId: "gifts", amountCents: -500 },
  ]);
  await store.setCategory(q, [parcel.id], "gifts");
  await store.setCategory(q, [books.id], "entertainment");
  await store.saveNote(q, parcel.id, "for the office");

  expect(await upload(later)).toMatchObject({
    added: 2,
    changed: 2,
    missing: 1,
  });

  expect(await latest("Green Basket Market")).toMatchObject({
    id: basket.id,
    categorySource: "manual",
  });
  expect(await db.select().from(splits)).toHaveLength(2);
  const reset = await latest("Parcel Supply");
  expect(reset).toMatchObject({
    amountCents: -6310,
    categoryId: "uncategorized",
    reviewReason: "changed",
    note: "for the office",
    previous: { amountCents: -5875, categoryId: "gifts" },
  });
  expect(await latest("Harbor Books")).toMatchObject({
    categoryId: "entertainment",
    reviewReason: "missing",
  });

  await store.restorePrevious(q, reset.id);
  expect(await latest("Parcel Supply")).toMatchObject({
    categoryId: "gifts",
    reviewReason: null,
    previous: null,
  });

  // It comes back in a wider file, with its category intact.
  await upload(first.filter((r) => r.merchant === "Harbor Books"));
  expect(await latest("Harbor Books")).toMatchObject({
    categoryId: "entertainment",
    reviewReason: null,
  });
});

it("rejects a commit when something changed after the preview", async () => {
  const { digest } = await previewImport(q, later);
  await upload(later);
  await expect(
    commitImport(q, {
      fileName: "x",
      rows: later,
      digest,
      differentRows: [],
      flagMissing: true,
    }),
  ).rejects.toBeInstanceOf(StalePreviewError);
});

it("asks about each personal payment that no rule fits", async () => {
  const venmo = await find("Venmo");
  expect(venmo).toHaveLength(6);
  expect(venmo.every((t) => t.reviewReason === "personal_payment")).toBe(true);
  const shown = async () => {
    const rows = await db
      .select({ n: count(), id: shownCategory() })
      .from(transactions)
      .where(eq(transactions.merchant, "Venmo"))
      .groupBy(sql`2`);
    return Object.fromEntries(rows.map((r) => [r.id, r.n]));
  };
  expect(await shown()).toEqual({ uncategorized: 5, "personal-payments": 1 });
  const waiting = await db.select().from(transactions).where(inReview());
  expect(waiting.length).toBeGreaterThan(0);
  expect(waiting.every((t) => t.date >= "2026-11-28")).toBe(true);
  expect(waiting.some((t) => askedTooLongAgo(t))).toBe(false);

  // A bulk edit skips only the one Review is still asking about.
  expect(
    await store.setCategory(
      q,
      venmo.map((t) => t.id),
      "dining",
    ),
  ).toEqual({ updated: 5, skipped: 1 });
  await store.setCategory(q, [venmo[0].id], "dining");
  await upload(later);
  const after = await find("Venmo");
  expect(after[0]).toMatchObject({
    date: "2026-12-28",
    reviewReason: "personal_payment",
  });
  expect(after[1]).toMatchObject({ categoryId: "dining", reviewReason: null });
});

it("keeps old changed and missing transactions in Review", async () => {
  const [old] = (await find("Green Basket Market")).slice(-1);
  expect(old.date < "2026-11-28").toBe(true);
  for (const reviewReason of ["changed", "missing"] as const) {
    await db
      .update(transactions)
      .set({ reviewReason })
      .where(eq(transactions.id, old.id));
    const ids = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(inReview());
    expect(ids).toContainEqual({ id: old.id });
  }
});

it("lets a rule sort personal payments, and asks again without it", async () => {
  const [mine] = await find("Venmo");
  await store.setCategory(q, [mine.id], "gifts");
  const conditions = { text: "venmo" };
  expect(await store.previewRule(q, conditions)).toMatchObject({
    matches: 5,
    manual: 1,
  });
  const add = () => store.saveRule(q, { conditions, categoryId: "housing" });
  const categoriesOf = async () =>
    (await find("Venmo")).map((t) => [t.categoryId, t.reviewReason]);
  const waiting = await categoriesOf();

  await add();
  expect(await categoriesOf()).toEqual([
    ["gifts", null],
    ...Array(5).fill(["housing", null]),
  ]);
  const zelle = await find("Zelle");
  expect(zelle.every((t) => t.reviewReason === "personal_payment")).toBe(true);
  await store.undoLast(q);
  expect(await categoriesOf()).toEqual(waiting);

  await add();
  await upload(later);
  expect((await find("Venmo"))[0]).toMatchObject({
    date: "2026-12-28",
    categoryId: "housing",
    reviewReason: null,
  });
  const [rule] = await db.select().from(rules);
  await store.deleteRule(q, rule.id);
  expect((await find("Venmo"))[0].reviewReason).toBe("personal_payment");
});

it("applies a rule to past and future rows, but not manual choices", async () => {
  const [one, two] = await find("Corner Coffee");
  await store.setCategory(q, [one.id], "gifts");
  await store.saveRule(q, {
    conditions: { merchantKey: two.merchantKey },
    categoryId: "shopping",
  });
  const [, second] = await find("Corner Coffee");
  expect(
    (await find("Corner Coffee")).find((t) => t.id === one.id)!.categoryId,
  ).toBe("gifts");
  expect(second.categorySource).toBe("rule");
  await upload(later);
  expect(await latest("Corner Coffee")).toMatchObject({
    date: "2026-12-28",
    categoryId: "shopping",
  });
  const [rule] = await db.select().from(rules);
  await store.deleteRule(q, rule.id);
  expect(await latest("Corner Coffee")).toMatchObject({
    categoryId: "dining",
    categorySource: "bank",
  });
});

it("undoes edits newest first", async () => {
  const before = await db.select().from(transactions).orderBy(transactions.id);
  const t = await latest("Parcel Supply");
  await store.setCategoryForMerchant(q, t.id, "gifts");
  await store.saveRule(q, {
    conditions: { text: "noodle" },
    categoryId: "travel",
  });
  await store.renameMerchant(q, t.id, "Parcel");
  expect(await store.undoLast(q)).toBe("Merchant name");
  expect(await store.undoLast(q)).toBe("New rule");
  expect(await db.select().from(rules)).toHaveLength(0);
  expect(await store.undoLast(q)).toBe("Category change");
  expect(await store.undoLast(q)).toBeNull();
  expect(await db.select().from(transactions).orderBy(transactions.id)).toEqual(
    before,
  );
});

it("refuses a split that doesn't add up", async () => {
  const t = await latest("Parcel Supply");
  await expect(
    store.saveSplits(q, t.id, [
      { categoryId: "gifts", amountCents: -1 },
      { categoryId: "other", amountCents: -2 },
    ]),
  ).rejects.toThrow("add up");
});

it("moves everything when merging a category", async () => {
  await store.saveBudget(q, [
    { categoryId: "dining", cents: 100_00 },
    { categoryId: "groceries", cents: 200_00 },
  ]);
  await store.mergeCategory(q, "dining", "groceries");
  expect(await db.select().from(budgets)).toMatchObject([
    { categoryId: "groceries", cents: 300_00 },
  ]);
  await expect(
    store.saveBudget(q, [{ categoryId: "income", cents: 1 }]),
  ).rejects.toThrow(/spending categories/);
  expect((await latest("Noodle House")).categoryId).toBe("groceries");
  await expect(
    store.mergeCategory(q, "uncategorized", "other"),
  ).rejects.toThrow();
});

it("handles investment accounts and transfers between accounts", async () => {
  const row = (
    account: string,
    externalId: string,
    amountCents: number,
    bankCategory: string,
    date = "2026-12-20",
  ): IncomingRow => ({
    account,
    externalId,
    date,
    amountCents,
    bankCategory,
    description: externalId,
    merchant: null,
    status: "posted",
  });
  const sorted = async () =>
    Object.fromEntries(
      (await db.select().from(transactions))
        .filter((t) => t.externalId?.startsWith("i-"))
        .map((t) => [t.externalId!.slice(2), t.categoryId]),
    );
  const broker = [
    row("Broker", "i-deposit", 50000, "deposit"),
    row("Broker", "i-buy", -50000, "buy"),
    row("Broker", "i-dividend", 1200, "dividend"),
    row("Broker", "i-reinvest", -1200, "buy"),
  ];
  const bank = [row("Bank", "i-out", -50000, "TRANSFER_OUT", "2026-12-19")];

  await upload(bank);
  expect(await sorted()).toEqual({ out: "uncategorized" });
  // The other side arrives later and completes the pair.
  await upload(broker);
  const expected = {
    out: "transfer",
    deposit: "transfer",
    buy: "investment-activity",
    dividend: "investment-income",
    reinvest: "investment-activity",
  };
  expect(await sorted()).toEqual(expected);
  expect(await upload(broker)).toMatchObject({ unchanged: 4, changed: 0 });
  expect(await sorted()).toEqual(expected);

  const [buy] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.externalId, "i-buy"));
  await store.setCategory(q, [buy.id], "gifts");
  await store.setAccountKind(q, buy.accountId, "bank");
  expect(await sorted()).toMatchObject({
    buy: "gifts",
    reinvest: "uncategorized",
  });
  await store.setAccountKind(q, buy.accountId, "investment");
  expect(await sorted()).toEqual({ ...expected, buy: "gifts" });
});
