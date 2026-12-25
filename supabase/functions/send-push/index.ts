// Edge Function "send-push": verschickt offene Benachrichtigungen als Web-Push.
// In den Funktions-Einstellungen "Verify JWT" AUSSCHALTEN – geschützt wird über CRON_SECRET.
// Benötigte Secrets: CRON_SECRET, VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (mailto:du@…)
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    return new Response("Verboten", { status: 401 });
  }

  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const key = keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, key);

  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT")!,
    Deno.env.get("VAPID_PUBLIC")!,
    Deno.env.get("VAPID_PRIVATE")!,
  );

  // Offene Einträge in einem Schritt "abholen", damit nichts doppelt verschickt wird
  const { data: notes, error } = await db.from("notifications")
    .update({ pushed: true }).eq("pushed", false).select();
  if (error) return new Response(error.message, { status: 500 });

  const { data: subs } = await db.from("push_subscriptions").select("*");
  let sent = 0;
  for (const n of notes ?? []) {
    // Sehr alte Meldungen (z. B. vor der Push-Einrichtung) nicht mehr senden
    if (Date.now() - Date.parse(n.created_at) > 24 * 3600 * 1000) continue;
    const payload = JSON.stringify({
      title: n.title,
      body: n.body,
      url: n.activity_id ? `#aktivitaet/${n.activity_id}` : "#news",
    });
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 86400 },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { // Gerät nicht mehr angemeldet
          await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        } else console.error("Push fehlgeschlagen", code, e);
      }
    }));
  }
  return Response.json({ notifications: notes?.length ?? 0, sent });
});
