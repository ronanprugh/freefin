import "server-only";
import { z } from "zod";
import { addDays } from "@/lib/dates";
import type { Prices } from "@/lib/holdings";

const answer = z.object({
  chart: z.object({
    result: z.tuple([
      z.object({
        meta: z.object({ currency: z.literal("USD"), gmtoffset: z.number() }),
        timestamp: z.array(z.number()),
        indicators: z.object({
          quote: z.tuple([z.object({ close: z.array(z.number().nullable()) })]),
        }),
        events: z
          .object({
            splits: z
              .record(
                z.string(),
                z.object({
                  date: z.number(),
                  numerator: z.number().positive(),
                  denominator: z.number().positive(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    ]),
  }),
});

async function pricesOf(
  ticker: string,
  from: string,
  to: string,
): Promise<Prices | null> {
  const seconds = (day: string) => String(Date.parse(day) / 1000);
  const query = new URLSearchParams({
    // Reaches back over a holiday weekend.
    period1: seconds(addDays(from, -7)),
    period2: seconds(addDays(to, 1)),
    interval: "1d",
    events: "split",
  });
  const symbol = encodeURIComponent(ticker.replace(".", "-"));
  try {
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?${query}`,
      { cache: "no-store", signal: AbortSignal.timeout(8_000) },
    );
    if (!response.ok) return null;
    const parsed = answer.safeParse(await response.json());
    if (!parsed.success) return null;
    const [{ meta, timestamp, indicators, events }] = parsed.data.chart.result;
    const day = (at: number) =>
      new Date((at + meta.gmtoffset) * 1000).toISOString().slice(0, 10);
    const { close } = indicators.quote[0];
    return {
      closes: timestamp.flatMap((at, i) =>
        close[i] ? [{ day: day(at), price: close[i] }] : [],
      ),
      splits: Object.values(events?.splits ?? {}).map((s) => ({
        day: day(s.date),
        ratio: s.numerator / s.denominator,
      })),
    };
  } catch {
    return null;
  }
}

/**
 * Daily closing prices from Yahoo Finance, which is unofficial and can stop
 * working. It is only told the tickers. Those it can't answer are left out.
 */
export async function loadPrices(tickers: string[], from: string, to: string) {
  const found = new Map<string, Prices>();
  const left = tickers.filter((t) => /^[A-Z][A-Z0-9.-]{0,9}$/.test(t));
  const work = async () => {
    for (let t = left.pop(); t; t = left.pop()) {
      const prices = await pricesOf(t, from, to);
      if (prices) found.set(t, prices);
    }
  };
  await Promise.all(Array.from({ length: 5 }, work));
  return found;
}
