import { categoryHexes } from "@/lib/category-color";

/** Each color's name in a theme file, and its variable in globals.css. */
export const COLOR_VARS = {
  background: "ground",
  panel: "raised",
  lines: "line",
  text: "ink",
  mutedText: "soft",
  card: "band",
  cardText: "band-ink",
  cardMutedText: "band-soft",
  button: "fill",
  buttonText: "on-fill",
  accent: "bar",
  attention: "ask",
  attentionBackground: "ask-ground",
  moneyOut: "out",
  moneyIn: "in",
  checking: "checking",
  savings: "savings",
  investments: "investments",
  cardsAndLoans: "owed",
  stripe1: "stripe-1",
  stripe2: "stripe-2",
  stripe3: "stripe-3",
  stripe4: "stripe-4",
  stripe5: "stripe-5",
} as const;
export type ColorName = keyof typeof COLOR_VARS;
export const COLOR_NAMES = Object.keys(COLOR_VARS) as ColorName[];
export type Colors = Record<ColorName, string> & {
  /** Light around the top card and the buttons, in themes that have it. */
  glow?: string;
};

export interface ThemeColors {
  name: string;
  light: Colors;
  dark: Colors;
}
/** The owner's own theme. It can change category colors too, by category id. */
export interface CustomTheme extends ThemeColors {
  categories: { light: Record<string, string>; dark: Record<string, string> };
}

const SHARED = {
  light: {
    attention: "#a14a00",
    attentionBackground: "#ffe8cb",
    moneyOut: "#b3262a",
    moneyIn: "#1b7337",
    checking: "#24506b",
    savings: "#24786f",
    investments: "#b67a08",
    cardsAndLoans: "#c2452c",
  },
  dark: {
    attention: "#ffa559",
    attentionBackground: "#3b2816",
    moneyOut: "#ff9080",
    moneyIn: "#6fd08a",
    checking: "#7fb6dc",
    savings: "#5cc9bd",
    investments: "#f2b632",
    cardsAndLoans: "#ff8a6b",
  },
};

/** background, panel, lines, text, muted, card, button, button text, accent */
type Main = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

function theme(
  name: string,
  stripes: [string, string, string, string, string],
  light: Main,
  dark: Main,
): ThemeColors {
  const build = (mode: "light" | "dark", m: Main): Colors => ({
    background: m[0],
    panel: m[1],
    lines: m[2],
    text: m[3],
    mutedText: m[4],
    card: m[5],
    cardText: m[3],
    cardMutedText: m[4],
    button: m[6],
    buttonText: m[7],
    accent: m[8],
    ...SHARED[mode],
    stripe1: stripes[0],
    stripe2: stripes[1],
    stripe3: stripes[2],
    stripe4: stripes[3],
    stripe5: stripes[4],
  });
  return { name, light: build("light", light), dark: build("dark", dark) };
}

/** Neon signs glow, and need brighter amounts than the shared ones. */
const withNeon = (t: ThemeColors): ThemeColors => ({
  ...t,
  light: {
    ...t.light,
    attention: "#a1006f",
    attentionBackground: "#fdff9e",
    moneyOut: "#cc0052",
    moneyIn: "#0a7a00",
    checking: "#0089a3",
    savings: "#0a8a00",
    investments: "#a020ff",
    cardsAndLoans: "#e6007e",
    glow: "#ff2bd6",
  },
  dark: {
    ...t.dark,
    attention: "#f6ff00",
    attentionBackground: "#2b2a00",
    moneyOut: "#ff5c9a",
    moneyIn: "#39ff14",
    checking: "#00e5ff",
    savings: "#39ff14",
    investments: "#f6ff00",
    cardsAndLoans: "#ff2bd6",
    glow: "#ff2bd6",
  },
});

/** The first is the default, and has to match globals.css. */
// prettier-ignore
export const PRESETS = {
  retro: theme("Retro stripes",
    ["#f2b632", "#ee8a2c", "#dc5238", "#2f8f87", "#24506b"],
    ["#fffcf5", "#fdf1da", "#eadcc0", "#152b38", "#56636a", "#fff4de", "#24506b", "#ffffff", "#2f8f87"],
    ["#101b23", "#1b2a34", "#30434f", "#fff4de", "#b3bcbc", "#1b2a34", "#f2b632", "#152b38", "#4fb8ae"]),
  ocean: theme("Ocean",
    ["#a8e0ef", "#56bddb", "#2a8fc7", "#1c62a5", "#153a70"],
    ["#f7fbff", "#e6f1fb", "#c9dcec", "#0f2a43", "#4d6579", "#e3f0fc", "#0b5cad", "#ffffff", "#0a8294"],
    ["#0b1622", "#14263a", "#2a4159", "#e6f2ff", "#a3b8cc", "#14263a", "#5cb3ff", "#06233f", "#3cc3d6"]),
  forest: theme("Forest",
    ["#d9c46a", "#a7bd52", "#6a9c4a", "#3a7549", "#1f4a35"],
    ["#fafcf6", "#eaf2e1", "#d0ddc3", "#1c2e1f", "#55664f", "#e7f1dc", "#2f6b3a", "#ffffff", "#5f8020"],
    ["#111a13", "#1c2a1f", "#34483a", "#eaf4e4", "#adbdaa", "#1c2a1f", "#8fce7f", "#10240f", "#b5cf5a"]),
  lavender: theme("Lavender",
    ["#f3c6e5", "#d3a4ea", "#a983e2", "#7a5fc9", "#4c3f94"],
    ["#fcfaff", "#f1ebfc", "#dccff0", "#2a1f42", "#655a7a", "#f4eefe", "#6a45b8", "#ffffff", "#8b5fd6"],
    ["#16121f", "#231c33", "#41365a", "#f2ebff", "#bbb0cf", "#231c33", "#c0a2ff", "#241546", "#a98be8"]),
  rose: theme("Rose",
    ["#ffd1c4", "#f7a1a4", "#e46a85", "#b53f6b", "#74294f"],
    ["#fffafa", "#fdebee", "#f0d0d6", "#3d1c26", "#775560", "#fde7eb", "#b3335a", "#ffffff", "#c04a6e"],
    ["#1d1215", "#2e1c22", "#50343d", "#ffecef", "#cfb0b8", "#2e1c22", "#ff9ab5", "#42101f", "#ec7d9c"]),
  sunset: theme("Sunset",
    ["#ffd166", "#ff9f5a", "#f26b5e", "#b8447a", "#5b2e78"],
    ["#fffaf7", "#ffeadf", "#f3d0c0", "#3b1d2c", "#795660", "#ffe8db", "#8e3069", "#ffffff", "#c94f2b"],
    ["#1d1220", "#2f1d31", "#523752", "#ffeee3", "#d0b3bd", "#2f1d31", "#ff9d5c", "#3c1509", "#ff7b6b"]),
  mint: theme("Mint",
    ["#c9f2d0", "#8fe0bd", "#4fc3a8", "#23988f", "#146370"],
    ["#f8fdfb", "#e2f5ee", "#c2e1d5", "#12302b", "#4b6a62", "#def5ec", "#0b7560", "#ffffff", "#0f8570"],
    ["#0d1a18", "#162a26", "#2c4842", "#e2faf2", "#a2bfb6", "#162a26", "#5fe0bb", "#05291f", "#3cc6a6"]),
  nordic: theme("Nordic",
    ["#e5c97f", "#cf8a6c", "#b9656e", "#7fa9bd", "#4d6c99"],
    ["#f8f9fb", "#eef1f6", "#d0d8e3", "#2b3442", "#59657a", "#eef2f8", "#4a6a97", "#ffffff", "#4a7d91"],
    ["#1f252f", "#2a313e", "#465164", "#eceff4", "#b4bfcf", "#2a313e", "#8fc1d3", "#1d2733", "#81b3c9"]),
  graphite: theme("Graphite",
    ["#d4d4d4", "#ababab", "#828282", "#5a5a5a", "#333333"],
    ["#fbfbfb", "#efefef", "#d8d8d8", "#1c1c1c", "#5e5e5e", "#eeeeee", "#2b2b2b", "#ffffff", "#6b6b6b"],
    ["#121212", "#1f1f1f", "#3a3a3a", "#f2f2f2", "#b0b0b0", "#1f1f1f", "#ededed", "#161616", "#a8a8a8"]),
  espresso: theme("Espresso",
    ["#ead0a4", "#d1a06a", "#a86e42", "#774a30", "#452c22"],
    ["#fdf9f4", "#f6ecdf", "#dfcdb8", "#33221a", "#6b5648", "#f9f0e4", "#7a4a2b", "#ffffff", "#a2693b"],
    ["#191210", "#291e1a", "#49382f", "#f8ebdd", "#c6b1a0", "#291e1a", "#e0a96d", "#2f1a0c", "#c98d55"]),
  neon: withNeon(theme("Neon",
    ["#39ff14", "#f6ff00", "#ff2bd6", "#a020ff", "#00e5ff"],
    ["#fdfbff", "#f1f0ff", "#ff7ae3", "#17003a", "#5a3f86", "#effffb", "#d4009f", "#ffffff", "#0089a3"],
    ["#05010f", "#130726", "#8a1fd6", "#f6f0ff", "#c9b8f5", "#0d0420", "#39ff14", "#062400", "#ff2bd6"])),
};
export type PresetId = keyof typeof PRESETS;
export type PaletteId = PresetId | "custom";
export const PRESET_IDS = Object.keys(PRESETS) as [PresetId, ...PresetId[]];

/** Variables that replace the ones in globals.css, for the chosen mode. */
export function themeCss(
  t: ThemeColors & Partial<CustomTheme>,
  mode: "system" | "light" | "dark",
): string {
  const rules = (m: "light" | "dark") =>
    `:root:root{${[
      ...COLOR_NAMES.map((n) => `--${COLOR_VARS[n]}:${t[m][n]}`),
      ...(t[m].glow ? [`--glow:0 0 1.25rem -0.25rem ${t[m].glow}`] : []),
      ...Object.entries(t.categories?.[m] ?? {}).map(
        ([id, hex]) => `--cat-${id}:${hex}`,
      ),
    ].join(";")}}`;
  return mode === "system"
    ? `${rules("light")}@media (prefers-color-scheme:dark){${rules("dark")}}`
    : rules(mode);
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** From 1, the same, to 21, black on white. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

interface Named {
  id: string;
  name: string;
}
const hasColor = (c: Named) => c.id !== "uncategorized";

/** What a downloaded theme holds, in an order that's easy to read. */
export function toFile(
  t: ThemeColors & Partial<CustomTheme>,
  categories: Named[],
) {
  const side = (m: "light" | "dark") => ({
    ...Object.fromEntries(COLOR_NAMES.map((n) => [n, t[m][n]])),
    ...(t[m].glow && { glow: t[m].glow }),
    categories: Object.fromEntries(
      categories
        .filter(hasColor)
        .map((c) => [
          c.name,
          t.categories?.[m][c.id] ?? categoryHexes(c.id)[m === "light" ? 0 : 1],
        ]),
    ),
  });
  return { name: t.name, light: side("light"), dark: side("dark") };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function readHex(v: unknown): string | null {
  const hex = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-f]{3}$/.test(hex)) return hex.replace(/[0-9a-f]/g, "$&$&");
  return null;
}

/** Pairs that have to stay readable, or Settings could become unusable. */
const READABLE: [ColorName, ColorName][] = [
  ["text", "background"],
  ["text", "panel"],
  ["cardText", "card"],
  ["buttonText", "button"],
];

/**
 * Reads an edited theme file. Colors left out keep the default. Only hex colors
 * get through, because they go into the page's CSS.
 */
export function fromFile(
  input: unknown,
  categories: Named[],
): { theme: CustomTheme; skipped: string[] } | { problem: string } {
  if (!isObject(input) || (!isObject(input.light) && !isObject(input.dark)))
    return {
      problem:
        "That isn't a theme file. Download the current theme and change its colors.",
    };
  const name =
    typeof input.name === "string" ? input.name.trim().slice(0, 40) : "";
  const theme: CustomTheme = {
    name: name || "My theme",
    light: { ...PRESETS.retro.light },
    dark: { ...PRESETS.retro.dark },
    categories: { light: {}, dark: {} },
  };
  const ids = new Map(
    categories.filter(hasColor).map((c) => [c.name.toLowerCase(), c.id]),
  );
  const skipped = new Set<string>();
  for (const m of ["light", "dark"] as const) {
    const side = input[m] ?? {};
    if (!isObject(side))
      return { problem: `"${m}" should be a list of colors.` };
    const { categories: own = {}, ...colors } = side;
    if (!isObject(own))
      return { problem: `"categories" in ${m} should be a list of colors.` };
    const bad = (key: string, v: unknown) => ({
      problem: `"${key.slice(0, 40)}" in ${m} is ${JSON.stringify(v)?.slice(0, 30)}. Use a hex color like #24506b.`,
    });
    for (const [key, v] of Object.entries(colors)) {
      if (key !== "glow" && !Object.hasOwn(COLOR_VARS, key)) {
        skipped.add(key.slice(0, 40));
        continue;
      }
      const hex = readHex(v);
      if (!hex) return bad(key, v);
      theme[m][key as ColorName | "glow"] = hex;
    }
    for (const [key, v] of Object.entries(own)) {
      const id = ids.get(key.trim().toLowerCase());
      if (!id) {
        skipped.add(key.slice(0, 40));
        continue;
      }
      const hex = readHex(v);
      if (!hex) return bad(key, v);
      theme.categories[m][id] = hex;
    }
    for (const [a, b] of READABLE)
      if (contrast(theme[m][a], theme[m][b]) < 3)
        return {
          problem: `In ${m}, "${a}" is too close to "${b}" to read. Make one lighter or darker.`,
        };
  }
  return { theme, skipped: [...skipped] };
}
