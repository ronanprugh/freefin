import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession, signInSkipped } from "@/lib/server/auth";
import { SignInDetailsForm } from "./form";

export const metadata: Metadata = { title: "Username and password" };

export default async function PasswordPage() {
  if (signInSkipped()) redirect("/settings");
  const session = await currentSession();
  if (session.state === "out") redirect("/login");
  const setup = session.state === "setup";
  const { username, temporary } = session.credential;
  return (
    <main className="grid min-h-dvh place-items-center bg-band p-6 text-band-ink">
      <div className="w-full max-w-sm">
        <h1>
          {temporary
            ? "Finish setting up"
            : setup
              ? "Choose a username"
              : "Username and password"}
        </h1>
        <p className="mt-2 mb-6">
          {temporary
            ? "Choose a username, and replace your temporary password."
            : setup
              ? "You'll use it with your password from now on."
              : "Saving signs out every other device."}
        </p>
        <SignInDetailsForm
          username={username ?? ""}
          password={temporary ? "required" : setup ? "keep" : "optional"}
        />
        {!setup && (
          <Link className="mt-4 inline-block underline" href="/settings">
            Cancel
          </Link>
        )}
      </div>
    </main>
  );
}
