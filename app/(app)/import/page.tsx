import type { Metadata } from "next";
import Link from "next/link";
import { ImportForm } from "@/components/import-form";
import { requireUser } from "@/lib/server/auth";
import { loadAccounts } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Upload" };

export default async function ImportPage() {
  await requireUser();
  const accounts = await loadAccounts();
  return (
    <div className="page">
      <h1>Upload a CSV</h1>
      <p className="mt-2 max-w-prose text-soft">
        Overlapping dates are fine. Transactions you already have keep their
        categories, and nothing is saved until you confirm. To skip uploads,{" "}
        <Link className="underline underline-offset-4" href="/settings#banks">
          link your bank
        </Link>
        .
      </p>
      <ImportForm
        accounts={accounts.map((a) => ({
          name: a.original,
          nickname: a.nickname,
          synced: a.bank !== null,
        }))}
      />
    </div>
  );
}
