import { builtInLogo } from "@/lib/bank-logos";
import { isSignedIn } from "@/lib/server/auth";
import { loadLogo } from "@/lib/server/queries";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isSignedIn()))
    return new Response("Sign in first.", { status: 401 });
  const bank = await loadLogo((await params).id);
  const image = (body: BodyInit, type: string) =>
    new Response(body, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=604800",
      },
    });
  if (bank?.logo) return image(Buffer.from(bank.logo, "base64"), "image/png");
  const drawn = bank && builtInLogo(bank.name);
  return drawn
    ? image(drawn, "image/svg+xml")
    : new Response("No logo.", { status: 404 });
}
