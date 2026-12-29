import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Reset password" };

export default function ResetPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-band p-6 text-band-ink">
      <div className="w-full max-w-sm">
        <h1>Choose a new password</h1>
        <p className="mt-2 mb-6">
          Your username stays the same. This signs you out on every other
          device.
        </p>
        <ResetForm />
        <Link
          className="mt-4 inline-block font-semibold underline"
          href="/login"
        >
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
