import { GET } from "./route";

vi.mock("@/db", () => ({ getDb: async () => ({}) }));
vi.mock("@/lib/server/bank-sync", () => ({
  syncEveryone: async () => ({ synced: 0, failed: 0 }),
}));
const ask = (authorization?: string) =>
  GET(
    new Request("http://localhost/api/sync", {
      headers: authorization ? { authorization } : {},
    }),
  );
afterEach(() => {
  vi.unstubAllEnvs();
});

it("runs only for a caller that knows the secret", async () => {
  vi.stubEnv("CRON_SECRET", "right");
  expect((await ask()).status).toBe(401);
  expect((await ask("Bearer wrong")).status).toBe(401);
  expect((await ask("Bearer right")).status).toBe(200);
});

it("stays closed when no secret is set", async () => {
  vi.stubEnv("CRON_SECRET", "");
  for (const sent of [undefined, "Bearer ", "Bearer undefined"])
    expect((await ask(sent)).status).toBe(401);
});
