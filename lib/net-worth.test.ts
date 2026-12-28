import { groupOf, totalByDay, totalNow } from "./net-worth";

const at = (day: number, cents: number) => ({ day: `2026-12-0${day}`, cents });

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
