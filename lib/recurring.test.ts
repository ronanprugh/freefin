import { findRecurring, type Charge, type Hidden } from "./recurring";

const TODAY = "2026-12-28";
const KINDS = new Map([
  ["subscriptions", "expense"],
  ["transfer", "transfer"],
] as const);
let n = 0;
const pay = (
  name: string,
  categoryId: string,
  ...list: [date: string, dollars: number][]
): Charge[] =>
  list.map(([date, dollars]) => ({
    id: `t${++n}`,
    date,
    amountCents: Math.round(-dollars * 100),
    merchantKey: name.toLowerCase(),
    label: name,
    account: "Sample Card",
    categoryId,
    investment: false,
  }));
const find = (txns: Charge[], hidden: Hidden[] = []) =>
  findRecurring(txns, KINDS, hidden, TODAY);

it("finds monthly and yearly charges, with when the next is due", () => {
  const { active } = find([
    ...pay(
      "Streamly",
      "entertainment",
      ["2026-10-14", 12],
      ["2026-11-14", 12],
      ["2026-12-14", 12],
    ),
    ...pay("Domainry", "other", ["2025-03-02", 20], ["2026-03-02", 22]),
  ]);
  expect(active.map((r) => [r.label, r.period, r.cents, r.next])).toEqual([
    ["Streamly", "month", 1200, "2027-01-14"],
    ["Domainry", "year", 2200, "2027-03-02"],
  ]);
});

it("tells a new price from one that moves around", () => {
  const { active } = find([
    ...pay(
      "Streamly",
      "subscriptions",
      ["2026-10-14", 12],
      ["2026-11-14", 12],
      ["2026-12-14", 14],
    ),
    ...pay(
      "City Power",
      "utilities",
      ["2026-10-20", 60],
      ["2026-11-19", 84],
      ["2026-12-20", 96],
    ),
  ]);
  expect(active.map((r) => [r.cents, r.was, r.varies])).toEqual([
    [1400, 1200, false],
    [8000, null, true],
  ]);
});

it("adds up a utility's charges, however much they change", () => {
  const { active, stopped } = find(
    pay(
      "City Power",
      "utilities",
      ["2026-09-09", 15],
      ["2026-09-11", 20],
      ["2026-10-08", 90],
      ["2026-10-12", 30],
      ["2026-12-09", 25],
      ["2026-12-11", 15],
    ),
  );
  expect(stopped).toEqual([]);
  expect(active.map((r) => [r.cents, r.varies, r.next])).toEqual([
    [6500, true, "2027-01-12"],
  ]);
  expect(active[0].charges.map((c) => c.cents)).toEqual([4000, 12000, 3500]);
});

it("keeps two subscriptions from one merchant apart", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  const { active } = find([
    ...pay(
      "Fruit",
      "subscriptions",
      ...months.map((m): [string, number] => [`${m}-05`, 3]),
    ),
    ...pay(
      "Fruit",
      "subscriptions",
      ...months.map((m): [string, number] => [`${m}-06`, 11]),
    ),
  ]);
  expect(active.map((r) => r.cents)).toEqual([300, 1100]);
});

it("leaves out habits, transfers and chance", () => {
  const weekly = Array.from({ length: 20 }, (_, i): [string, number] => [
    new Date(Date.parse("2026-08-10") + i * 7 * 86_400_000)
      .toISOString()
      .slice(0, 10),
    6,
  ]);
  const { active, stopped } = find([
    ...pay("Corner Coffee", "dining", ...weekly),
    ...pay(
      "Noodle House",
      "dining",
      ["2026-10-02", 31],
      ["2026-11-01", 34],
      ["2026-12-02", 29],
    ),
    ...pay(
      "Card Payment",
      "transfer",
      ["2026-10-02", 50],
      ["2026-11-02", 50],
      ["2026-12-02", 50],
    ),
    ...pay("Bike Shop", "shopping", ["2026-11-03", 40], ["2026-12-03", 40]),
  ]);
  expect([...active, ...stopped]).toEqual([]);
});

it("survives a missing month and the ends of months", () => {
  const { active } = find(
    pay(
      "Gym",
      "health",
      ["2026-07-31", 30],
      ["2026-08-31", 30],
      ["2026-10-31", 30],
      ["2026-11-30", 30],
    ),
  );
  expect(active).toHaveLength(1);
  expect(active[0].next).toBe("2026-12-31");
  expect(active[0].charges).toHaveLength(4);
});

it("separates the ones that stopped, and the ones the owner hid", () => {
  const old = pay(
    "Old Mag",
    "subscriptions",
    ["2026-07-01", 5],
    ["2026-08-01", 5],
    ["2026-09-01", 5],
  );
  const kept = pay(
    "Boxes",
    "subscriptions",
    ["2026-11-20", 25],
    ["2026-12-20", 25],
  );
  expect(find([...old, ...kept]).stopped.map((r) => r.label)).toEqual([
    "Old Mag",
  ]);
  const hide = { merchantKey: "boxes", period: "month", cents: 2400 } as const;
  const r = find([...old, ...kept], [hide]);
  expect(r.active).toEqual([]);
  expect(r.hidden.map((x) => x.label)).toEqual(["Boxes"]);
  // Another price from the same merchant is a different subscription.
  expect(find(kept, [{ ...hide, cents: 900 }]).active).toHaveLength(1);
});
