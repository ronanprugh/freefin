export interface Slice {
  key: string;
  cents: number;
  /** From 0 to 1. */
  share: number;
  /** An SVG path in a 100 by 100 box. */
  path: string;
}

const OUTER = 50;
const INNER = 31;

/** A ring from the top, clockwise. Refunds larger than the spending have none. */
export function pieSlices(list: { key: string; cents: number }[]): Slice[] {
  const spent = list.filter((c) => c.cents > 0);
  const total = spent.reduce((n, c) => n + c.cents, 0);
  let from = 0;
  return spent.map((c) => {
    const share = c.cents / total;
    // A full circle has no arc, so it stops just short.
    const to = from + Math.min(share, 0.99999);
    const at = (turn: number, r: number) => {
      const a = turn * 2 * Math.PI;
      return `${(50 + r * Math.sin(a)).toFixed(3)} ${(50 - r * Math.cos(a)).toFixed(3)}`;
    };
    const large = to - from > 0.5 ? 1 : 0;
    const path = `M${at(from, OUTER)}A${OUTER} ${OUTER} 0 ${large} 1 ${at(to, OUTER)}L${at(to, INNER)}A${INNER} ${INNER} 0 ${large} 0 ${at(from, INNER)}Z`;
    from += share;
    return { ...c, share, path };
  });
}

/** 12%, or "<1%" for a sliver. */
export const formatShare = (share: number) =>
  share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;
