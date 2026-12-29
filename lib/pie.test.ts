import { formatShare, pieSlices } from "./pie";

it("gives each category its part of the ring", () => {
  const slices = pieSlices([
    { key: "housing", cents: 7500 },
    { key: "dining", cents: 2500 },
    { key: "shopping", cents: -400 },
  ]);
  expect(slices.map((s) => [s.key, s.share])).toEqual([
    ["housing", 0.75],
    ["dining", 0.25],
  ]);
  // Housing goes from the top around to the left, the long way.
  expect(slices[0].path).toMatch(
    /^M50\.000 0\.000A50 50 0 1 1 0\.000 50\.000L/,
  );
  expect(slices[1].path).toMatch(
    /^M0\.000 50\.000A50 50 0 0 1 50\.000 0\.000L/,
  );
});

it("can draw a single category, or none", () => {
  const [only] = pieSlices([{ key: "housing", cents: 100 }]);
  expect(only.share).toBe(1);
  expect(only.path).not.toMatch(/^M(\S+ \S+)A50 50 0 1 1 \1L/);
  expect(pieSlices([{ key: "shopping", cents: -5 }])).toEqual([]);
});

it("rounds shares", () => {
  expect([0.004, 0.126, 1].map(formatShare)).toEqual(["<1%", "13%", "100%"]);
});
