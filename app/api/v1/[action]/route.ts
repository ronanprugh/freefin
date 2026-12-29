import { getDb } from "@/db";
import { respond } from "@/lib/api";

/** A bank sync can take minutes. */
export const maxDuration = 300;

export const POST = async (
  request: Request,
  { params }: { params: Promise<{ action: string }> },
) => respond(await getDb(), request, (await params).action);
