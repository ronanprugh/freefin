import {
  budgetFor,
  pastMonths,
  percentOf,
  usualCents,
  usualShares,
} from "./budget";
import type { Flow } from "./spending";

const flow = (date: string, categoryId: string, dollars: number): Flow => ({
  date,
  categoryId,
  label: "x",
  spent: dollars * 100,
  earned: 0,
});
const rent = ["2026-09", "2026-10", "2026-11"].map((m) =>
  flow(`${m}-01`, "housing", 1000),
);
const food = ["2026-09", "2026-10", "2026-11"].flatMap((m) =>
  ["05", "15", "25"].map((d) => flow(`${m}-${d}`, "groceries", 100)),
);

it("paces rent by the day it's paid and food by how it's spread", () => {
  const all = [
    ...rent,
    ...food,
    flow("2026-12-01", "housing", 1000),
    flow("2026-12-04", "groceries", 200),
    flow("2026-12-06", "travel", 50),
  ];
  const b = budgetFor(
    all,
    new Map([
      ["groceries", 300_00],
      ["housing", 1000_00],
    ]),
    "2026-12",
    10,
  );
  expect(b.lines).toEqual([
    {
      categoryId: "housing",
      target: 1000_00,
      spent: 1000_00,
      pace: 1000_00,
      percent: 100,
      state: "on",
    },
    {
      categoryId: "groceries",
      target: 300_00,
      spent: 200_00,
      pace: 100_00,
      percent: 66,
      state: "ahead",
    },
  ]);
  expect(b).toMatchObject({
    target: 1300_00,
    spent: 1200_00,
    pace: 1100_00,
    daysLeft: 22,
    rest: [{ categoryId: "travel", spent: 50_00 }],
  });
  expect(b.line).toHaveLength(10);
  expect(b.line.at(-1)).toBe(b.spent);
  expect(b.paceLine).toHaveLength(31);
  expect(b.paceLine.at(-1)).toBe(b.target);
});

it("spreads evenly without two months to go by", () => {
  expect(usualShares([rent[0]], ["2026-09"], 4)).toEqual([0.25, 0.5, 0.75, 1]);
  expect(usualShares([], [], 2)).toEqual([0.5, 1]);
});

it("never lets the pace fall or pass the target after refunds", () => {
  const list = ["2026-10", "2026-11"].flatMap((m) => [
    flow(`${m}-02`, "shopping", 200),
    flow(`${m}-20`, "shopping", -100),
  ]);
  const shares = usualShares(list, ["2026-10", "2026-11"], 31);
  expect(shares).toEqual(shares.toSorted((a, b) => a - b));
  expect(Math.max(...shares)).toBe(1);
});

it("says over, under and on", () => {
  const one = (spent: number, day: number) =>
    budgetFor(
      [flow("2026-12-01", "gifts", spent)],
      new Map([["gifts", 100_00]]),
      "2026-12",
      day,
    ).lines[0].state;
  expect(one(100.01, 31)).toBe("over");
  expect(one(100, 31)).toBe("on");
  expect(one(50, 31)).toBe("under");
  expect(one(50, 3)).toBe("ahead");
});

it("rounds percentages away from 100", () => {
  expect(percentOf(99_99, 100_00)).toBe(99);
  expect(percentOf(100_00, 100_00)).toBe(100);
  expect(percentOf(100_01, 100_00)).toBe(101);
  expect(percentOf(-5_00, 100_00)).toBe(0);
});

it("takes the middle month as usual", () => {
  expect(usualCents([100, 120, 9000])).toBe(120);
  expect(usualCents([100, 200])).toBe(150);
  expect(usualCents([0, 0, 50])).toBe(0);
  expect(usualCents([])).toBe(0);
  expect(pastMonths(rent, "2026-12")).toEqual([
    "2026-09",
    "2026-10",
    "2026-11",
  ]);
});
