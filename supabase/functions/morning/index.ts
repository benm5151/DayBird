// Daybird — morning edge function: the on-time doorbell for the daily email. The database clock (migration-12.sql) and the
// GitHub Action both ring it; it calls send-daily with the DAILY_SECRET that Supabase already holds, so no secret has to
// be copied anywhere else. Deploy with "Verify JWT" OFF: the caller has no sign-in.
//
// Safe to leave open: it takes no input, does nothing outside 5 to 9 AM Eastern, and send-daily sends once a day, so the
// most a stranger can do is start this morning's email a few minutes early.
//
//   POST → { ok: true } once send-daily has answered, or { ok: true, outsideWindow: true, hour }

const FROM = 5, UNTIL = 9;   // Eastern hours: from 5:00 up to, not including, 9:00
export const easternHour = (d = new Date()) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(d));

export async function handler(req: Request, now = new Date()): Promise<Response> {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const hour = easternHour(now);
  if (hour < FROM || hour >= UNTIL) return json({ ok: true, outsideWindow: true, hour });
  const secret = (Deno.env.get("DAILY_SECRET") || "").trim(), url = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  if (!secret) return json({ error: "DAILY_SECRET secret not set" }, 500);
  try {
    const r = await fetch(`${url}/functions/v1/send-daily`, {
      method: "POST", headers: { "x-daily-secret": secret, "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(140000),
    });
    if (!r.ok) { console.error("morning: send-daily answered", r.status); return json({ error: "The morning email did not go out.", status: r.status }, 502); }
    const { sent = 0, subscribers = 0 } = await r.json().catch(() => ({}));
    console.log(`morning: sent ${sent} of ${subscribers}`);
    return json({ ok: true });   // the counts stay in the log, not in an open answer
  } catch (e) {
    console.error("morning failed:", e);
    return json({ error: "The morning email did not go out." }, 502);
  }
}
// The guard lets a test import this file without starting a server.
if (!(globalThis as any).__DAYBIRD_TEST__) Deno.serve((req) => handler(req));

const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
