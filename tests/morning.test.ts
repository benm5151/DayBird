// The morning doorbell: only 5 to 9 AM Eastern, in summer and winter, and no counts or secrets in the answer.
//   deno test --allow-env --no-check tests/morning.test.ts
(globalThis as any).__DAYBIRD_TEST__ = true;
Deno.env.set("DAILY_SECRET", "s3cret"); Deno.env.set("SUPABASE_URL", "https://proj.supabase.co");
const { handler, easternHour } = await import("../supabase/functions/morning/index.ts");
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };
const post = () => new Request("https://x/morning", { method: "POST" });
async function withFetch(answer: Response, fn: (calls: any[]) => Promise<void>) {
  const real = globalThis.fetch, calls: any[] = [];
  globalThis.fetch = ((url: string, init: any) => { calls.push({ url, init }); return Promise.resolve(answer); }) as typeof fetch;
  try { await fn(calls); } finally { globalThis.fetch = real; }
}
Deno.test("the three clock times: one lands at 5:40 Eastern in each season", () => {
  eq(["2026-12-26T09:40Z", "2026-12-26T10:40Z", "2027-07-01T09:40Z", "2027-07-01T11:40Z"].map((d) => easternHour(new Date(d))), [4, 5, 5, 7]);
});
Deno.test("outside the window nothing is called", () => withFetch(new Response("{}"), async (calls) => {
  for (const d of ["2026-12-26T05:00Z", "2026-12-26T09:40Z", "2026-12-26T14:00Z", "2026-12-26T17:00Z"]) eq((await (await handler(post(), new Date(d))).json()).outsideWindow, true);
  eq(calls.length, 0);
}));
Deno.test("inside the window it calls send-daily with the secret and keeps the counts to itself", () => withFetch(new Response('{"ok":true,"sent":3,"subscribers":4}'), async (calls) => {
  const r = await handler(post(), new Date("2026-12-26T10:40Z")); eq(await r.json(), { ok: true });
  eq(calls[0].url, "https://proj.supabase.co/functions/v1/send-daily"); eq(calls[0].init.headers["x-daily-secret"], "s3cret");
}));
Deno.test("a failure is an error, so the Action shows it", () => withFetch(new Response("no", { status: 500 }), async () => { eq((await handler(post(), new Date("2026-12-26T10:40Z"))).status, 502); }));
Deno.test("GET is refused", async () => eq((await handler(new Request("https://x/morning"))).status, 405));
