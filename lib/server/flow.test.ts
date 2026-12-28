/** Whole uploads and corrections against a throwaway database. */
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import { rules, splits, transactions } from "@/db/schema";
import { guessMapping, readCsv, toRows } from "@/lib/import/csv";
import type { IncomingRow } from "@/lib/types";
import { OWNER_ID } from "./credentials";
import { commitImport, previewImport, StalePreviewError } from "./imports";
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
  // Bulk and merchant-wide edits still leave the others waiting.
  expect(
    await store.setCategory(
      q,
      venmo.map((t) => t.id),
      "dining",
    ),
  ).toEqual({ updated: 0, skipped: 6 });
  expect(await store.setCategoryForMerchant(q, venmo[0].id, "dining")).toEqual({
    updated: 1,
    skipped: 5,
  });
  await upload(later);
  const after = await find("Venmo");
  expect(after[0]).toMatchObject({
    date: "2026-12-28",
    reviewReason: "personal_payment",
  });
  expect(after[1]).toMatchObject({ categoryId: "dining", reviewReason: null });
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
  await store.mergeCategory(q, "dining", "groceries");
  expect((await latest("Noodle House")).categoryId).toBe("groceries");
  await expect(
    store.mergeCategory(q, "uncategorized", "other"),
  ).rejects.toThrow();
});
