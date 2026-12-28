/** How far back a sync reads. Plaid keeps about two years at most. */
export const HISTORY_DAYS = 730;

export const SYNC_RANGES = {
  month: { label: "1 month", days: 31 },
  quarter: { label: "3 months", days: 92 },
  half: { label: "6 months", days: 183 },
  year: { label: "1 year", days: 365 },
  all: { label: "All time", days: HISTORY_DAYS },
} as const;

export type SyncRange = keyof typeof SYNC_RANGES;
