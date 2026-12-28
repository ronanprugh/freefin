import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { ToastProvider } from "@/components/toast";
import { requireOwner } from "@/lib/server/auth";
import { loadShell } from "@/lib/server/queries";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  await requireOwner();
  const { review, undo } = await loadShell();
  return (
    <ToastProvider>
      <Nav review={review} undo={undo} />
      <main className="pb-24 sm:pb-8">{children}</main>
    </ToastProvider>
  );
}
