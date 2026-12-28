import "server-only";
import { and, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import { transactions } from "@/db/schema";
import { monthBefore, today } from "@/lib/dates";
import { UNCATEGORIZED } from "@/lib/types";

type Row = typeof transactions.$inferSelect;

export const currentDay = (now?: Date) =>
  today(process.env.APP_TIMEZONE || undefined, now);

/**
 * Review only asks what a transaction was for a month. Older ones count as
 * Uncategorized. This is worked out when reading, so nothing has to run daily.
 * Changed and missing ones stay, because they may make the totals wrong.
 */
const cutoff = () => monthBefore(currentDay());

export const askedTooLongAgo = (t: Pick<Row, "date" | "reviewReason">) =>
  (t.reviewReason === "personal_payment" ||
    t.reviewReason === "uncategorized") &&
  t.date < cutoff();

/** The same test in SQL: still waiting in Review. */
export const inReview = () =>
  and(
    isNotNull(transactions.reviewReason),
    or(
      inArray(transactions.reviewReason, ["changed", "missing"]),
      gte(transactions.date, cutoff()),
    ),
  );

/** The category to show, in SQL. */
export const shownCategory = () =>
  sql<string>`case when ${transactions.reviewReason} = 'personal_payment' and ${transactions.date} < ${cutoff()}::date then ${UNCATEGORIZED}::text else ${transactions.categoryId} end`;
