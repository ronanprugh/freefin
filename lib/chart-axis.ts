import { addMonths, dayNumber, formatDay, formatMonthShort } from "@/lib/dates";

/** Round amounts, about four apart, that reach past both ends. */
export function amountTicks(low: number, high: number): number[] {
  const span = high - low || Math.abs(high) * 0.1 || 10_000;
  const raw = span / 4;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(
    100,
    [1, 2, 2.5, 5, 10].find((n) => n * size >= raw)! * size,
  );
  const first = Math.floor(low / step);
  let last = Math.ceil(high / step);
  if (last === first) last++;
  return Array.from({ length: last - first + 1 }, (_, i) =>
    Math.round((first + i) * step),
  );
}

export interface DayTick {
  day: string;
  label: string;
  /** Goes on a line of its own, where the year starts. */
  year?: string;
}

/** The first of some months, or a few days when it's all within two months. */
export function dayTicks(from: string, to: string, most = 6): DayTick[] {
  const months: string[] = [];
  for (let m = from.slice(0, 7); `${m}-01` <= to; m = addMonths(m, 1))
    if (`${m}-01` >= from) months.push(m);
  if (months.length < 3) {
    const days = dayNumber(to) - dayNumber(from);
    const parts = Math.min(days, 4);
    const list = Array.from({ length: parts + 1 }, (_, i) =>
      new Date(
        (dayNumber(from) + Math.round((days * i) / (parts || 1))) * 86_400_000,
      )
        .toISOString()
        .slice(0, 10),
    );
    return list.map((day) => ({ day, label: formatDay(day) }));
  }
  const every = Math.ceil(months.length / most);
  return months
    .filter((_, i) => i % every === 0)
    .map((m, i, shown) => ({
      day: `${m}-01`,
      label: formatMonthShort(m),
      year:
        m.slice(0, 4) === shown[i - 1]?.slice(0, 4) ? undefined : m.slice(0, 4),
    }));
}

/** Round amounts between the labeled ones, for short marks. */
export function amountMarks(amounts: number[]): number[] {
  const step = amounts[1] - amounts[0];
  // Quarters of 20 and fifths of the rest are round.
  const parts =
    String(step).startsWith("2") && !String(step).startsWith("25") ? 4 : 5;
  return amounts
    .slice(0, -1)
    .flatMap((a) =>
      Array.from({ length: parts - 1 }, (_, i) => a + (step * (i + 1)) / parts),
    );
}

/** The months, or the days of a short history, that have no label. */
export function dayMarks(from: string, to: string, labeled: DayTick[]) {
  const all: string[] = [];
  if (labeled.every((t) => t.day.endsWith("-01")) && labeled.length > 2)
    for (let m = from.slice(0, 7); `${m}-01` <= to; m = addMonths(m, 1))
      all.push(`${m}-01`);
  else
    for (let d = dayNumber(from); d <= dayNumber(to); d++)
      all.push(new Date(d * 86_400_000).toISOString().slice(0, 10));
  return all.filter((d) => d >= from && !labeled.some((t) => t.day === d));
}
