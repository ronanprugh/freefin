/**
 * One color per starter category, for light and dark backgrounds. They are 18
 * degrees of hue apart, alternating in lightness, and at least 3:1 against the
 * page. Neighbors still look alike, so a name always goes with the color.
 */
const COLORS: Record<string, [light: string, dark: string]> = {
  housing: ["#035eaa", "#3a9bfd"],
  utilities: ["#a07f03", "#eebe0c"],
  groceries: ["#047215", "#4ab24d"],
  dining: ["#a52c01", "#ee6b47"],
  transport: ["#05697c", "#06aac7"],
  shopping: ["#c4529f", "#ffa1dc"],
  entertainment: ["#9d63d2", "#d6b1ff"],
  subscriptions: ["#5d79e8", "#aec2fe"],
  health: ["#d54e5b", "#feaaac"],
  travel: ["#0c9599", "#11dfe4"],
  gifts: ["#a3215a", "#e86494"],
  atm: ["#6c9204", "#a9d750"],
  fees: ["#c76503", "#ffaf7a"],
  other: ["#098ec3", "#7ad0fe"],
  income: ["#099b6a", "#2fe5a2"],
  transfer: ["#046d5f", "#0bb09b"],
  reimbursed: ["#805202", "#ce8708"],
  "investment-activity": ["#5d45b6", "#9583fa"],
  "investment-income": ["#646104", "#a29e03"],
  "personal-payments": ["#893192", "#ca6fd3"],
};

/** The hex of a color in OKLCH, which is even in lightness across hues. */
function oklchHex(l: number, c: number, hue: number): string {
  const h = (hue * Math.PI) / 180;
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
  return `#${channels
    .map((n) => {
      const v = Math.min(1, Math.max(0, n));
      const s = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
      return Math.round(s * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/** Categories the owner added get a steady color from their id. */
export function categoryHexes(id: string): [light: string, dark: string] {
  const known = COLORS[id];
  if (known) return known;
  let hue = 0;
  for (const c of id) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return [oklchHex(0.54, 0.1, hue), oklchHex(0.75, 0.1, hue)];
}

/** A CSS color, which the owner's own theme can replace. */
export function categoryColor(id: string): string {
  if (id === "uncategorized" || id === "split") return "var(--soft)";
  const [light, dark] = categoryHexes(id);
  return `var(--cat-${id}, light-dark(${light}, ${dark}))`;
}
