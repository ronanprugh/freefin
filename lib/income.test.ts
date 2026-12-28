import { incomeType, incomeFor, payerName, type IncomeTxn } from "./income";
import type { CategoryKind } from "./types";

const categories: { id: string; name: string; kind: CategoryKind }[] = [
  { id: "income", name: "Income", kind: "income" },
  { id: "side", name: "Side work", kind: "income" },
  { id: "food", name: "Food", kind: "expense" },
];
const t = (over: Partial<IncomeTxn>): IncomeTxn => ({
  date: "2026-03-13",
  amountCents: 200000,
  categoryId: "income",
  categorySource: "bank",
  label: "ACME WIDGETS PAYROLL PPD ID: 1234567890",
  description: over.label ?? "ACME WIDGETS PAYROLL PPD ID: 1234567890",
  bankCategory: "INCOME",
  account: "Checking",
  investment: false,
  splits: [],
  ...over,
});
const year = (list: IncomeTxn[]) =>
  incomeFor(list, categories, "2026", "2026-04");

it.each([
  ["ACME WIDGETS PAYROLL PPD ID: 1234567890", "Acme Widgets"],
  ["204417 ACME WIDGETS DIR DEP CCD ID: 99", "Acme Widgets"],
  ["STATE OF N.D. NDSTTAXRFD PPD ID: 1", "State of N.D."],
  ["IRS TREAS 310 TAX REF PPD ID: 1", "IRS Treas 310"],
  ["Zelle payment from Sam Lee BACab12cd34", "Zelle payment from Sam Lee"],
  ["REMOTE ONLINE DEPOSIT # 1", "Remote Online Deposit"],
  ["Northwind Payroll", "Northwind"],
  ["PAYROLL", "Payroll"],
])("names who paid: %s", (label, name) => {
  expect(payerName(label)).toBe(name);
  // The page links to a search for this text.
  expect(label.toLowerCase()).toContain(name.toLowerCase());
});

it("tells kinds of income apart", () => {
  const type = (label: string) =>
    incomeType({ label, description: label, bankCategory: "INCOME" });
  expect(
    [
      "ACME PAYROLL",
      "STATE NDSTTAXRFD",
      "INTEREST PAYMENT",
      "REMOTE ONLINE DEPOSIT",
    ].map(type),
  ).toEqual(["Paychecks", "Tax refunds", "Interest", "Other income"]);
});

it("groups payments by kind and payer", () => {
  const v = year([
    t({}),
    t({ date: "2026-03-27" }),
    t({ date: "2026-02-13", amountCents: 500000 }),
    t({ label: "STATE OF N.D. NDSTTAXRFD PPD ID: 1", amountCents: 30000 }),
    t({ label: "Pottery stall", categoryId: "side", amountCents: 4000 }),
    t({ date: "2025-12-19" }),
    t({ categoryId: "food", amountCents: -900 }),
  ]);
  expect(v.total).toBe(934000);
  expect(v.types.map((x) => [x.name, x.cents])).toEqual([
    ["Paychecks", 900000],
    ["Tax refunds", 30000],
    ["Side work", 4000],
  ]);
  expect(v.types[0].sources).toMatchObject([
    { name: "Acme Widgets", typical: 200000 },
  ]);
  expect(v.types[0].sources[0].payments.map((p) => p.date)).toEqual([
    "2026-03-27",
    "2026-03-13",
    "2026-02-13",
  ]);
  expect(v.months[2]).toEqual({ month: "2026-03", pay: 400000, other: 34000 });
});

it("joins a paycheck split between two accounts", () => {
  const savings = { account: "Savings", label: "ACME WIDGETS" };
  const v = year([
    t({ date: "2026-03-13" }),
    t({ date: "2026-03-11", amountCents: 50000, ...savings }),
    t({ date: "2026-03-27" }),
    t({ date: "2026-03-23", amountCents: 50000, ...savings }),
    // Two in one account are two payments.
    t({ date: "2026-03-28", amountCents: 1000 }),
  ]);
  expect(v.types).toHaveLength(1);
  expect(v.types[0].sources).toMatchObject([
    {
      cents: 501000,
      typical: 250000,
      payments: [
        { date: "2026-03-28", cents: 1000 },
        { cents: 250000, accounts: ["Savings", "Checking"] },
        { cents: 250000 },
      ],
    },
  ]);
});

it("averages full months, from the first one with data", () => {
  const v = year([
    t({ date: "2026-02-13" }),
    t({ date: "2026-03-13" }),
    t({ date: "2026-04-10" }),
  ]);
  expect(v.average).toBe(200000);
  expect(year([t({ date: "2026-04-10" })]).average).toBeNull();
});

it("shows unsorted money in without counting it", () => {
  const v = year([
    t({ categorySource: "none", categoryId: "uncategorized", label: "Check" }),
    t({
      categorySource: "none",
      categoryId: "uncategorized",
      amountCents: -100,
      label: "Shop",
    }),
    t({
      categorySource: "investment",
      categoryId: "investment-income",
      investment: true,
      amountCents: 700,
    }),
  ]);
  expect(v).toMatchObject({ total: 0, invested: 700, types: [] });
  expect(v.waiting).toMatchObject({
    count: 1,
    cents: 200000,
    sources: [{ name: "Check" }],
  });
});

it("counts only the income part of a split", () => {
  const v = year([
    t({
      categorySource: "manual",
      splits: [
        { categoryId: "income", amountCents: 150000 },
        { categoryId: "food", amountCents: 50000 },
      ],
    }),
  ]);
  expect(v.total).toBe(150000);
});

it("breaks down a single month against the ones before it", () => {
  const v = incomeFor(
    [
      t({ date: "2025-12-19", amountCents: 100000 }),
      t({ date: "2026-01-16", amountCents: 300000 }),
      t({ date: "2026-02-13" }),
      t({ date: "2026-02-20", categorySource: "none", categoryId: "x" }),
      t({ date: "2026-03-13" }),
    ],
    categories,
    "2026-02",
    "2026-04",
  );
  expect(v).toMatchObject({
    total: 200000,
    average: 200000,
    waiting: { count: 1 },
  });
  expect(v.types[0].sources[0].payments).toHaveLength(1);
  expect(v.months.map((m) => m.month)).toEqual([
    "2025-12",
    "2026-01",
    "2026-02",
  ]);
});
