import { connection } from "next/server";
import Link from "next/link";
import { Nav } from "@/components/nav";
import { ToastProvider } from "@/components/toast";
import { requireUser } from "@/lib/server/auth";
import { loadShell, loadTheme } from "@/lib/server/queries";
import { themeCss } from "@/lib/themes";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  await requireUser();
  const [{ review, undo, stoppedBanks }, theme] = await Promise.all([
    loadShell(),
    loadTheme(),
  ]);
  return (
    <ToastProvider>
      {/* Read by the color-scheme rules in globals.css. */}
      <span hidden data-theme={theme.mode} />
      {theme.palette !== "retro" && (
        <style>{themeCss(theme.colors, theme.mode)}</style>
      )}
      <Nav review={review} undo={undo} />
      <main className="pb-24 sm:pb-8">
        {stoppedBanks.length > 0 && (
          <p className="bg-ask-ground px-4 py-3 text-center text-ask">
            {stoppedBanks.join(", ")} stopped syncing.{" "}
            <Link
              className="font-semibold underline underline-offset-4"
              href="/settings#banks"
            >
              Fix it in Settings
            </Link>
          </p>
        )}
        {children}
      </main>
    </ToastProvider>
  );
}
