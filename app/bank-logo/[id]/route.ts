import { isSignedIn } from "@/lib/server/auth";
import { loadLogo } from "@/lib/server/queries";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isSignedIn()))
    return new Response("Sign in first.", { status: 401 });
  const logo = await loadLogo((await params).id);
  if (!logo) return new Response("No logo.", { status: 404 });
  return new Response(Buffer.from(logo, "base64"), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=604800",
    },
  });
}
