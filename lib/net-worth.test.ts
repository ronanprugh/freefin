import { groupOf, monthsBefore, totalByDay, totalNow } from "./net-worth";

const at = (day: number, cents: number, estimated = false) => ({
  day: `2026-12-0${day}`,
  cents,
  estimated,
});

it("subtracts what is owed and carries a missed day forward", () => {
  const list = [
    { live: true, balances: [at(1, 1000), at(3, 1200)] },
    { live: true, balances: [at(1, -300), at(2, -400), at(3, -100)] },
    { live: true, balances: [] },
    { live: false, balances: [] },
  ];
  expect(totalByDay(list)).toEqual([at(1, 700), at(2, 600), at(3, 1100)]);
  expect(totalNow(list)).toBe(1100);
});

it("counts an account from its first balance until it stops syncing", () => {
  const list = [
    { live: true, balances: [at(1, 100), at(4, 100)] },
    { live: true, balances: [at(3, 50)] },
    { live: false, balances: [at(1, 7), at(2, 7)] },
  ];
  expect(totalByDay(list)).toEqual([
    at(1, 107),
    at(2, 107),
    at(3, 150),
    at(4, 150),
  ]);
  expect(totalNow(list)).toBe(150);
});

it("leaves out an account that was unlinked today", () => {
  const list = [
    { live: true, balances: [at(1, 100), at(2, 100)] },
    { live: false, balances: [at(1, 7), at(2, 7)] },
  ];
  expect(totalByDay(list).at(-1)).toEqual(at(2, totalNow(list)!));
});

it("has no total without balances", () => {
  expect(totalByDay([])).toEqual([]);
  expect(totalNow([{ live: false, balances: [at(1, 5)] }])).toBeNull();
});

it.each([
  ["Checking", { subtype: "checking", original: "Everyday" }],
  ["Checking", { subtype: null, original: "My Checking" }],
  ["Savings", { subtype: "savings", original: "Not checking" }],
  ["Savings", { subtype: "cd", original: "One year" }],
  ["Savings", { subtype: null, original: "Holiday fund" }],
  ["Investments", { kind: "investment" as const, subtype: "ira" }],
  ["Cards and loans", { owed: true, subtype: "credit card" }],
])("lists an account under %s", (group, a) =>
  expect(
    groupOf({
      owed: false,
      kind: "bank",
      original: "Account",
      ...a,
    }),
  ).toBe(group),
);

const txn = (date: string, amountCents: number, categoryId = "other") => ({
  date,
  amountCents,
  categoryId,
});

it("works a balance back to the first of each month", () => {
  const txns = [
    txn("2026-10-01", -5),
    txn("2026-10-02", -100),
    txn("2026-11-01", 700),
    txn("2026-11-20", -50),
    // After the known balance, so it isn't in it.
    txn("2026-12-11", -9999),
  ];
  const known = { day: "2026-12-10", cents: 1000 };
  expect(monthsBefore(known, "2026-10-01", "2026-12-10", false, txns)).toEqual([
    { day: "2026-10-01", cents: 450 },
    { day: "2026-11-01", cents: 1050 },
    { day: "2026-12-01", cents: 1000 },
  ]);
  // Only whole months that the transactions cover, and none after syncing began.
  expect(
    monthsBefore(known, "2026-10-02", "2026-12-01", false, txns),
  ).toHaveLength(1);
  // A card: buying made the debt bigger.
  expect(
    monthsBefore({ ...known, cents: -80 }, "2026-11-05", "2026-12-10", false, [
      txn("2026-12-05", -30),
    ]),
  ).toEqual([{ day: "2026-12-01", cents: -50 }]);
});

it("follows only money moved in and out of investments", () => {
  const known = { day: "2026-12-10", cents: 1000 };
  const back = (added: number) =>
    monthsBefore(known, "2026-12-01", "2026-12-10", true, [
      txn("2026-12-03", added, "transfer"),
      txn("2026-12-04", -400, "investment-activity"),
    ])[0].cents;
  expect(back(300)).toBe(700);
  expect(back(1500)).toBe(0);
});

it("marks a total as estimated while any part of it is", () => {
  const list = [
    { live: true, balances: [at(1, 1, true), at(3, 1)] },
    { live: true, balances: [at(2, 1)] },
  ];
  expect(totalByDay(list).map((p) => p.estimated)).toEqual([true, true, false]);
});
