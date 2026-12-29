import { readFileSync } from "node:fs";
import { categoryHexes } from "./category-color";
import {
  COLOR_NAMES,
  COLOR_VARS,
  contrast,
  fromFile,
  PRESETS,
  themeCss,
  toFile,
  type ColorName,
} from "./themes";

const MODES = ["light", "dark"] as const;
const starters = readFileSync("lib/category-color.ts", "utf8")
  .match(/^ {2}"?[\w-]+"?: \["#/gm)!
  .map((l) => l.match(/[\w-]+/)![0]);
const categories = [
  { id: "dining", name: "Dining and bars" },
  { id: "3f2a", name: "Pets" },
  { id: "uncategorized", name: "Uncategorized" },
];

it("has the same default colors as the style sheet", () => {
  const css = readFileSync("app/globals.css", "utf8");
  for (const n of COLOR_NAMES) {
    const [, light, dark] = css.match(
      new RegExp(`--${COLOR_VARS[n]}: (?:light-dark\\()?(#\\w+)(?:, (#\\w+))?`),
    )!;
    expect([n, light, dark ?? light]).toEqual([
      n,
      PRESETS.retro.light[n],
      PRESETS.retro.dark[n],
    ]);
  }
});

it.each(Object.entries(PRESETS))("%s is readable", (_, t) => {
  const low: string[] = [];
  for (const m of MODES) {
    const check = (a: ColorName, on: ColorName[], least: number) => {
      for (const b of on) {
        const c = contrast(t[m][a], t[m][b]);
        if (c < least) low.push(`${m} ${a} on ${b}: ${c.toFixed(2)}`);
      }
    };
    check("text", ["background", "panel"], 7);
    check("mutedText", ["background", "panel"], 4.5);
    check("cardText", ["card"], 7);
    check("cardMutedText", ["card"], 4.5);
    check("buttonText", ["button"], 4.5);
    check("button", ["background", "card"], 3);
    check("accent", ["background", "card"], 3);
    check("attention", ["background", "attentionBackground"], 4.5);
    check("moneyOut", ["background", "panel"], 4.5);
    check("moneyIn", ["background", "panel"], 4.5);
    for (const a of ["checking", "savings", "investments", "cardsAndLoans"])
      check(a as ColorName, ["background"], 3);
    for (const id of starters)
      for (const b of ["background", "card", "panel"] as const) {
        const c = contrast(categoryHexes(id)[m === "light" ? 0 : 1], t[m][b]);
        if (c < 3) low.push(`${m} ${id} on ${b}: ${c.toFixed(2)}`);
      }
  }
  expect(low).toEqual([]);
});

it("reads back the file it wrote", () => {
  const file = JSON.parse(JSON.stringify(toFile(PRESETS.ocean, categories)));
  expect(Object.keys(file.light.categories)).toEqual([
    "Dining and bars",
    "Pets",
  ]);
  const read = fromFile(file, categories);
  if ("problem" in read) throw new Error(read.problem);
  expect(read.skipped).toEqual([]);
  expect(read.theme).toMatchObject(PRESETS.ocean);
  expect(toFile(read.theme, categories)).toEqual(file);
});

it("keeps the glow of a theme that has one", () => {
  const read = fromFile(toFile(PRESETS.neon, categories), categories);
  if ("problem" in read) throw new Error(read.problem);
  expect(read.theme).toMatchObject(PRESETS.neon);
  expect(themeCss(read.theme, "dark")).toMatch(/--glow:0 0 [^;]+#ff2bd6/);
  expect(themeCss(PRESETS.ocean, "dark")).not.toContain("--glow");
});

it("keeps the default for colors that are left out", () => {
  const read = fromFile(
    {
      light: { button: "#25A", categories: { pets: "#123456", Gone: "#fff" } },
    },
    categories,
  );
  if ("problem" in read) throw new Error(read.problem);
  expect(read.theme.name).toBe("My theme");
  expect(read.theme.light.button).toBe("#2255aa");
  expect(read.theme.light.accent).toBe(PRESETS.retro.light.accent);
  expect(read.theme.dark).toEqual(PRESETS.retro.dark);
  expect(read.theme.categories.light).toEqual({ "3f2a": "#123456" });
  expect(read.skipped).toEqual(["Gone"]);
});

it("explains what is wrong with a file", () => {
  const problem = (file: unknown) => {
    const read = fromFile(file, categories);
    return "problem" in read ? read.problem : null;
  };
  expect(problem([1])).toMatch("isn't a theme file");
  expect(problem({ light: { button: "blue" } })).toBe(
    '"button" in light is "blue". Use a hex color like #24506b.',
  );
  expect(problem({ dark: { accent: "#fff}body{display:none" } })).toMatch(
    "hex",
  );
  expect(problem({ dark: { text: "#111", background: "#000" } })).toMatch(
    'In dark, "text" is too close to "background" to read.',
  );
});

it("follows the device only when asked to", () => {
  expect(themeCss(PRESETS.mint, "system")).toMatch(/prefers-color-scheme:dark/);
  const dark = themeCss(PRESETS.mint, "dark");
  expect(dark).toContain(`--ground:${PRESETS.mint.dark.background}`);
  expect(dark).not.toContain(PRESETS.mint.light.background);
});
