import type { Metadata } from "next";
import { RuleList } from "@/components/rule-list";
import { requireOwner } from "@/lib/server/auth";
import { loadAccounts, loadCategories, loadRules } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Rules" };

export default async function RulesPage() {
  await requireOwner();
  const [rules, categories, accounts] = await Promise.all([
    loadRules(),
    loadCategories(),
    loadAccounts(),
  ]);
  return (
    <div className="page">
      <h1>Rules</h1>
      <p className="mt-2 max-w-prose text-soft">
        The first rule that fits wins. Rules never change a category you set by
        hand, and never answer for Venmo or Zelle.
      </p>
      <RuleList rules={rules} categories={categories} accounts={accounts} />
    </div>
  );
}
