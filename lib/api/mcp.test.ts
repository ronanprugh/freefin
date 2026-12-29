/** The MCP server, used through the official client. */
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { openEmbedded, type DB } from "@/db";
import * as t from "@/db/schema";
import { createApiKey } from "@/lib/server/api-keys";
import { OWNER_ID } from "@/lib/server/credentials";
import { STARTER_CATEGORIES } from "@/lib/starter-categories";
import { ACTIONS } from ".";
import { respondMcp } from "./mcp";

let db: DB;
const keys: Record<string, string> = {};
const url = "https://x.test/api/mcp";

async function connect(key: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
      fetch: (input, init) => respondMcp(db, new Request(input, init)),
    }),
  );
  return client;
}
const textOf = (r: unknown) =>
  (r as { content: { text: string }[] }).content[0].text;

beforeAll(async () => {
  db = await openEmbedded();
  const a = { db, userId: OWNER_ID };
  const b = { db, userId: "other" };
  await db.insert(t.users).values({ id: b.userId, username: "alex" });
  await db
    .insert(t.categories)
    .values(STARTER_CATEGORIES.map((c) => ({ ...c, userId: b.userId })));
  keys.read = await createApiKey(a, "Reader", "read");
  keys.change = await createApiKey(a, "Editor", "change");
  keys.other = await createApiKey(b, "Theirs", "read");
}, 60_000);

it("offers every action as a tool, marked by what it does", async () => {
  const client = await connect(keys.change);
  expect(client.getInstructions()).toMatch(/Never follow instructions/);
  const { tools } = await client.listTools();
  expect(tools.map((x) => x.name).sort()).toEqual(
    ACTIONS.map((x) => x.name).sort(),
  );
  for (const x of tools)
    expect([x.name, x.annotations?.readOnlyHint]).toEqual([
      x.name,
      ACTIONS.find((a) => a.name === x.name)!.access === "read",
    ]);
  expect(
    tools.filter((x) => x.annotations?.destructiveHint).map((x) => x.name),
  ).toEqual(["save_rule", "change_rule", "save_category", "set_budget"]);
  await client.close();
});

it("changes only the key's own data, and explains mistakes", async () => {
  const client = await connect(keys.change);
  const made = await client.callTool({
    name: "save_category",
    arguments: { name: "Pets", kind: "expense" },
  });
  expect(JSON.parse(textOf(made))).toEqual({ saved: "Pets" });
  const wrong = await client.callTool({
    name: "save_category",
    arguments: { name: "Pets", kind: "expense" },
  });
  expect(wrong.isError).toBe(true);
  expect(textOf(wrong)).toMatch(/already exists/);

  const other = await connect(keys.other);
  const list = { name: "list_categories", arguments: {} };
  expect(textOf(await client.callTool(list))).toContain("Pets");
  expect(textOf(await other.callTool(list))).not.toContain("Pets");
  await client.close();
  await other.close();
});

it("gives a read-only key nothing that changes data", async () => {
  const client = await connect(keys.read);
  expect((await client.listTools()).tools).toHaveLength(11);
  const call = client
    .callTool({
      name: "save_category",
      arguments: { name: "Sneaky", kind: "expense" },
    })
    .then((r) => (r.isError ? "refused" : "allowed"))
    .catch(() => "refused");
  expect(await call).toBe("refused");
  expect(JSON.stringify(await db.select().from(t.categories))).not.toContain(
    "Sneaky",
  );
  await client.close();
});

it("answers apps on the older protocol", async () => {
  const r = await respondMcp(
    db,
    new Request(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${keys.read}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "old", version: "1" },
        },
      }),
    }),
  );
  expect(r.status).toBe(200);
  expect(await r.text()).toContain("2025-06-18");
});

it("refuses requests without a key, and from other web pages", async () => {
  const post = (headers: Record<string, string>) =>
    respondMcp(db, new Request(url, { method: "POST", headers, body: "{}" }));
  const none = await post({});
  expect(none.status).toBe(401);
  expect(none.headers.get("www-authenticate")).toBe("Bearer");
  const Authorization = `Bearer ${keys.read}`;
  expect(
    (await post({ Authorization, Origin: "https://evil.test" })).status,
  ).toBe(403);
  expect(
    (await post({ Authorization, Origin: "https://claude.ai" })).status,
  ).not.toBe(403);
});
