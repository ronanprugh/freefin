import type { Metadata } from "next";
import { ImportForm } from "@/components/import-form";
import { requireOwner } from "@/lib/server/auth";
import { loadAccounts } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Upload" };

export default async function ImportPage() {
  await requireOwner();
  const accounts = await loadAccounts();
  return (
    <div className="page">
      <h1>Upload a CSV</h1>
      <p className="mt-2 max-w-prose text-soft">
        Overlapping dates are fine. Transactions you already have keep their
        categories, and nothing is saved until you confirm.
      </p>
      <ImportForm accounts={accounts.map((a) => a.name)} />
    </div>
  );
}
