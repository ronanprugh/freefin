import { isSignedIn } from "@/lib/server/auth";
import { csvLine } from "@/lib/export";
import { currentDay, loadCategories, loadTxns } from "@/lib/server/queries";

/** One line per transaction, or one per part when it is split. */
export async function GET() {
  if (!(await isSignedIn()))
    return new Response("Sign in first.", { status: 401 });
  const [txns, categories] = await Promise.all([loadTxns(), loadCategories()]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const lines = txns.flatMap((t) =>
    (t.splits.length ? t.splits : [t]).map((part) =>
      csvLine([
        t.date,
        t.label,
        t.description,
        Number((part.amountCents / 100).toFixed(2)),
        names.get(part.categoryId) ?? "",
        t.account,
        t.pending ? "pending" : "posted",
        t.bankCategory,
        t.note,
      ]),
    ),
  );
  const head = csvLine([
    "Date",
    "Merchant",
    "Description",
    "Amount",
    "Category",
    "Account",
    "Status",
    "Bank category",
    "Note",
  ]);
  return new Response(head + lines.join(""), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="transactions-${currentDay()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
