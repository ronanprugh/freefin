import { flows, summarize, type SpendTxn } from "./spending";
import type { CategoryKind } from "./types";

const kinds = new Map<string, CategoryKind>([
  ["food", "expense"],
  ["fun", "expense"],
  ["pay", "income"],
  ["move", "transfer"],
  ["personal-payments", "expense"],
]);
const t = (over: Partial<SpendTxn>): SpendTxn => ({
  date: "2026-12-10",
  amountCents: -1000,
  categoryId: "food",
  categorySource: "manual",
  label: "Shop",
  splits: [],
  ...over,
});
const sum = (list: SpendTxn[]) => {
  const s = summarize(
    flows(list, kinds),
    "2026-12",
    ["2026-11", "2026-12"],
    28,
    30,
  );
  return s;
};

it("subtracts refunds and ignores transfers", () => {
  const s = sum([
    t({}),
    t({ amountCents: 300 }),
    t({ categoryId: "move", amountCents: -9999 }),
    t({ categoryId: "pay", amountCents: 5000 }),
  ]);
  expect([s.spent, s.earned]).toEqual([700, 5000]);
});

it("counts splits under their own categories", () => {
  const s = sum([
    t({
      splits: [
        { categoryId: "food", amountCents: -400 },
        { categoryId: "move", amountCents: -600 },
      ],
    }),
  ]);
  expect(s.categories).toEqual([{ key: "food", cents: 400 }]);
});

it("holds received personal payments until answered", () => {
  const p = {
    categoryId: "personal-payments",
    categorySource: "personal" as const,
  };
  expect(sum([t({ ...p })]).spent).toBe(1000);
  expect(sum([t({ ...p, amountCents: 800 })])).toMatchObject({
    spent: 0,
    earned: 0,
  });
});

it("compares with the same day last month", () => {
  const s = sum([
    t({}),
    t({ date: "2026-11-05", amountCents: -400 }),
    t({ date: "2026-11-30", amountCents: -9000 }),
  ]);
  expect(s.difference).toBe(600);
  expect(s.trend.map((m) => m.spent)).toEqual([9400, 1000]);
  expect(sum([t({})]).difference).toBeNull();
});
