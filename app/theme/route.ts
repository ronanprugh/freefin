import { isSignedIn } from "@/lib/server/auth";
import { loadCategories, loadTheme } from "@/lib/server/queries";
import { toFile } from "@/lib/themes";

/** The theme in use, as a file to edit and upload. */
export async function GET() {
  if (!(await isSignedIn()))
    return new Response("Sign in first.", { status: 401 });
  const [{ colors }, categories] = await Promise.all([
    loadTheme(),
    loadCategories(),
  ]);
  return new Response(
    `${JSON.stringify(toFile(colors, categories), null, 2)}\n`,
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="freefin-theme.json"',
        "Cache-Control": "no-store",
      },
    },
  );
}
