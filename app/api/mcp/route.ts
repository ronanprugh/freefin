import { getDb } from "@/db";
import { respondMcp } from "@/lib/api/mcp";

/** A bank sync can take minutes. */
export const maxDuration = 300;

const answer = async (request: Request) => respondMcp(await getDb(), request);
export { answer as GET, answer as POST, answer as DELETE };
