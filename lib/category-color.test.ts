import { readFileSync } from "node:fs";
import { categoryColor } from "./category-color";

const starters = ["0001_starter_categories", "0005_investments"]
  .flatMap((f) => [
    ...readFileSync(`db/migrations/${f}.sql`, "utf8").matchAll(
      /^\s*\('([a-z-]+)', '/gm,
    ),
  ])
  .map((m) => m[1])
  .concat("atm");

it("gives every starter category its own color", () => {
  const ids = [...new Set(starters)];
  expect(ids).toHaveLength(21);
  const colors = ids.map(categoryColor);
  expect(new Set(colors).size).toBe(21);
  // Only the gray one and none made up from the id.
  expect(colors.filter((c) => !c.includes("#"))).toEqual(["var(--soft)"]);
});

it("keeps the color of an added category", () => {
  expect(categoryColor("3f2a")).toBe(categoryColor("3f2a"));
  expect(categoryColor("3f2a")).not.toBe(categoryColor("3f2b"));
});
