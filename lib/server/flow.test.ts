/** Whole uploads and corrections against a throwaway database. */
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { openEmbedded, type DB } from "@/db";
import { rules, splits, transactions } from "@/db/schema";
import { guessMapping, readCsv, toRows } from "@/lib/import/csv";
import type { IncomingRow } from "@/lib/types";
import { commitImport, previewImport, StalePreviewError } from "./imports";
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
const upload = async (rows: IncomingRow[], over = {}) => {
  const { digest } = await previewImport(db, rows);
  return commitImport(db, {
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
  await store.saveSplits(db, basket.id, [
    { categoryId: "groceries", amountCents: basket.amountCents + 500 },
    { categoryId: "gifts", amountCents: -500 },
  ]);
  await store.setCategory(db, [parcel.id], "gifts");
  await store.setCategory(db, [books.id], "entertainment");
  await store.saveNote(db, parcel.id, "for the office");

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

  await store.restorePrevious(db, reset.id);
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
  const { digest } = await previewImport(db, later);
  await upload(later);
  await expect(
    commitImport(db, {
      fileName: "x",
      rows: later,
      digest,
      differentRows: [],
      flagMissing: true,
    }),
  ).rejects.toBeInstanceOf(StalePreviewError);
});

it("prompts for every personal payment, whatever the rules and bulk edits", async () => {
  await store.saveRule(db, {
    conditions: { text: "venmo" },
    categoryId: "dining",
  });
  const venmo = await find("Venmo");
  expect(venmo).toHaveLength(6);
  expect(venmo.every((t) => t.reviewReason === "personal_payment")).toBe(true);
  expect(
    await store.setCategory(
      db,
      venmo.map((t) => t.id),
      "dining",
    ),
  ).toEqual({ updated: 0, skipped: 6 });
  expect(await store.setCategoryForMerchant(db, venmo[0].id, "dining")).toEqual(
    { updated: 1, skipped: 5 },
  );
  await upload(later);
  const after = await find("Venmo");
  expect(after[0]).toMatchObject({
    date: "2026-12-28",
    reviewReason: "personal_payment",
  });
  expect(after[1]).toMatchObject({ categoryId: "dining", reviewReason: null });
});

it("applies a rule to past and future rows, but not manual choices", async () => {
  const [one, two] = await find("Corner Coffee");
  await store.setCategory(db, [one.id], "gifts");
  await store.saveRule(db, {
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
  await store.deleteRule(db, rule.id);
  expect(await latest("Corner Coffee")).toMatchObject({
    categoryId: "dining",
    categorySource: "bank",
  });
});

it("undoes edits newest first", async () => {
  const before = await db.select().from(transactions).orderBy(transactions.id);
  const t = await latest("Parcel Supply");
  await store.setCategoryForMerchant(db, t.id, "gifts");
  await store.saveRule(db, {
    conditions: { text: "noodle" },
    categoryId: "travel",
  });
  await store.renameMerchant(db, t.id, "Parcel");
  expect(await store.undoLast(db)).toBe("Merchant name");
  expect(await store.undoLast(db)).toBe("New rule");
  expect(await db.select().from(rules)).toHaveLength(0);
  expect(await store.undoLast(db)).toBe("Category change");
  expect(await store.undoLast(db)).toBeNull();
  expect(await db.select().from(transactions).orderBy(transactions.id)).toEqual(
    before,
  );
});

it("refuses a split that doesn't add up", async () => {
  const t = await latest("Parcel Supply");
  await expect(
    store.saveSplits(db, t.id, [
      { categoryId: "gifts", amountCents: -1 },
      { categoryId: "other", amountCents: -2 },
    ]),
  ).rejects.toThrow("add up");
});

it("moves everything when merging a category", async () => {
  await store.mergeCategory(db, "dining", "groceries");
  expect((await latest("Noodle House")).categoryId).toBe("groceries");
  await expect(
    store.mergeCategory(db, "uncategorized", "other"),
  ).rejects.toThrow();
});
