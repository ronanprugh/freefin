import { getDb } from "@/db";
import { respond } from "@/lib/api";

export const GET = async (request: Request) =>
  respond(await getDb(), request, null);
