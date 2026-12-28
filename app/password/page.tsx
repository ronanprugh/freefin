import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signInSkipped, signInState } from "@/lib/server/auth";
import { PasswordForm } from "./form";

export const metadata: Metadata = { title: "Change password" };

export default async function PasswordPage() {
  if (signInSkipped()) redirect("/settings");
  const state = await signInState();
  if (state === "out") redirect("/login");
  const temporary = state === "temporary";
  return (
    <main className="grid min-h-dvh place-items-center bg-band p-6 text-band-ink">
      <div className="w-full max-w-sm">
        <h1>{temporary ? "Choose your password" : "Change password"}</h1>
        <p className="mt-2 mb-6">
          {temporary
            ? "You signed in with a temporary password. Replace it to open your budget."
            : "Every other device will be signed out."}
        </p>
        <PasswordForm askCurrent={!temporary} />
        {!temporary && (
          <Link className="mt-4 inline-block underline" href="/settings">
            Cancel
          </Link>
        )}
      </div>
    </main>
  );
}
