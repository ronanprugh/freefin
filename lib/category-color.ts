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

/** A CSS color. Categories the owner added get a steady one from their id. */
export function categoryColor(id: string): string {
  if (id === "uncategorized" || id === "split") return "var(--soft)";
  const known = COLORS[id];
  if (known) return `light-dark(${known[0]}, ${known[1]})`;
  let hue = 0;
  for (const c of id) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return `light-dark(oklch(0.54 0.1 ${hue}), oklch(0.75 0.1 ${hue}))`;
}
