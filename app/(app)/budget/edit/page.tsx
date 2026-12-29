import type { Metadata } from "next";
import Link from "next/link";
import { BudgetForm } from "@/components/budget-form";
import { requireUser } from "@/lib/server/auth";
import { currentDay, loadBudget } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Edit budget" };

export default async function EditBudgetPage() {
  await requireUser();
  const { budget, choices, usualIncome } = await loadBudget(
    currentDay().slice(0, 7),
  );
  const made = budget.lines.length > 0;
  return (
    <div className="page max-w-2xl!">
      <div className="flex items-center justify-between gap-4">
        <h1>{made ? "Edit budget" : "Build your budget"}</h1>
        {made && (
          <Link
            href="/budget"
            className="flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            Cancel
          </Link>
        )}
      </div>
      <p className="mt-2 mb-6 max-w-prose text-soft">
        Set what you want to spend in a month. Leave a category empty to go
        without a target. &ldquo;Usually&rdquo; is a typical month out of your
        last six.
      </p>
      <BudgetForm choices={choices} usualIncome={usualIncome} />
    </div>
  );
}
