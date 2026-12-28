/**
 * Strips what banks add to a merchant's name (processor prefixes, dates, long
 * reference numbers) so that one merchant's charges share one key.
 */
export function merchantKey(text: string): string {
  const key = text
    .toUpperCase()
    .replace(/\b(SQ|TST|PY|PP|SP|IN)\s?\*/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " ")
    .replace(/#\s?\d+/g, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/\b(POS|ACH|DEBIT|PURCHASE|RECURRING|PENDING)\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return key || text.toUpperCase().trim();
}

const PERSONAL = /\b(venmo|zelle)/i;

export const isPersonalPayment = (t: {
  description: string;
  merchant: string | null;
}) => PERSONAL.test(t.description) || PERSONAL.test(t.merchant ?? "");

/** Shared words, 0 to 1. Used only to suggest pairs for confirmation. */
export function similarity(a: string, b: string): number {
  const x = new Set(a.split(" "));
  const y = new Set(b.split(" "));
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.min(x.size, y.size);
}
