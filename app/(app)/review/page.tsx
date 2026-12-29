import type { Metadata } from "next";
import Link from "next/link";
import { ReviewCard } from "@/components/review-card";
import { requireUser } from "@/lib/server/auth";
import { loadCategories, loadTxns } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Review" };

const GROUPS = [
  [
    "personal_payment",
    "Personal payments",
    "What was each Venmo or Zelle payment for?",
  ],
  [
    "changed",
    "Changed since last upload",
    "The bank changed these, so your category was cleared.",
  ],
  [
    "missing",
    "Missing from the last upload",
    "The file covered these dates but didn't include them.",
  ],
  ["uncategorized", "Not sorted", "No rule or bank category fits these."],
] as const;

export default async function ReviewPage() {
  await requireUser();
  const [txns, categories] = await Promise.all([
    loadTxns({ review: true }),
    loadCategories(),
  ]);
  return (
    <div className="page">
      <h1>Review</h1>
      <p className="mt-2 max-w-prose text-soft">
        Anything unanswered after a month moves to{" "}
        <Link
          className="underline"
          href="/?month=all&category=uncategorized#transactions"
        >
          Uncategorized
        </Link>
        .
      </p>
      {txns.length === 0 && (
        <p className="mt-3 text-soft">
          You&apos;re all caught up. New questions appear here after an upload.
        </p>
      )}
      {GROUPS.map(([reason, title, help]) => {
        const list = txns.filter((t) => t.reviewReason === reason);
        return (
          list.length > 0 && (
            <section key={reason} className="mt-8">
              <h2>
                {title} <span className="text-soft">{list.length}</span>
              </h2>
              <p className="mt-1 text-soft">{help}</p>
              <ul className="mt-3 grid gap-3">
                {list.map((t) => (
                  <ReviewCard key={t.id} txn={t} categories={categories} />
                ))}
              </ul>
            </section>
          )
        );
      })}
    </div>
  );
}
