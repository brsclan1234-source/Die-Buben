-- =====================================================================
-- Zeitgesteuerte Aufgaben: Erinnerungen und Push-Versand
-- ERST die zwei Platzhalter unten ersetzen, dann im SQL-Editor ausführen.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Jede Stunde zwischen 8 und 18 Uhr (UTC): Erinnerungen für morgen anlegen.
-- Funktioniert auch ohne Push (Anzeige unter der Glocke in der App).
select cron.schedule('erinnerungen', '0 8-18 * * *', 'select public.create_reminders()');

-- Nur für Push: jede Minute neue Benachrichtigungen verschicken.
select cron.schedule('push-versand', '* * * * *', $job$
  select net.http_post(
    url     := 'https://DEIN-PROJEKT.supabase.co/functions/v1/send-push',
    headers := '{"Content-Type":"application/json","x-cron-secret":"DEIN-CRON-GEHEIMNIS"}'::jsonb,
    body    := '{}'::jsonb
  )
  where exists (select 1 from public.notifications where not pushed);
$job$);
