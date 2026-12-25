-- =====================================================================
-- Gruppen-App: Datenbank, Rechte (RLS), Speicher und Echtzeit
-- Im Supabase SQL-Editor EINMAL komplett ausführen.
-- =====================================================================

-- ---------- Tabellen ----------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  bio         text not null default '' check (char_length(bio) <= 500),
  avatar_url  text check (avatar_url is null or avatar_url ~ '^https://'),
  role        text not null default 'member' check (role in ('admin','member')),
  seen_at     timestamptz not null default now(),   -- Benachrichtigungen gelesen bis
  created_at  timestamptz not null default now()
);

create table public.app_settings (          -- Design, für alle lesbar
  id     int primary key default 1 check (id = 1),
  design jsonb not null default '{}'::jsonb
);
insert into public.app_settings (id) values (1);

create table public.app_secrets (           -- nur für Admins
  id          int primary key default 1 check (id = 1),
  invite_code text not null check (char_length(invite_code) >= 6)
);
insert into public.app_secrets values (1, upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)));

create table public.activities (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 100),
  description text not null default '',
  day         date not null,
  start_time  time,
  location    text not null default '',
  maps_url    text check (maps_url is null or maps_url ~* '^https?://'),
  image_url   text check (image_url is null or image_url ~ '^https://'),
  notes       text not null default '',
  cancelled   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.responses (
  activity_id uuid not null references public.activities(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  status      text not null check (status in ('yes','no','maybe')),
  updated_at  timestamptz not null default now(),
  primary key (activity_id, user_id)
);

create table public.availability (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  day       date not null,
  status    text not null check (status in ('yes','no')),
  from_time time,
  to_time   time,
  note      text not null default '' check (char_length(note) <= 200),
  primary key (user_id, day)
);

create table public.notifications (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('new','changed','cancelled','reminder')),
  title       text not null,
  body        text not null default '',
  activity_id uuid references public.activities(id) on delete cascade,
  pushed      boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://'),
  user_id  uuid not null references public.profiles(id) on delete cascade,
  p256dh   text not null,
  auth     text not null
);

-- ---------- Hilfsfunktionen ----------
create function public.is_member() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid()) $$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

-- ---------- Registrierung: nur mit Einladungscode ----------
-- Die Rolle ist IMMER 'member', egal was der Browser mitschickt.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if upper(trim(coalesce(new.raw_user_meta_data->>'invite_code',''))) is distinct from
     (select upper(invite_code) from public.app_secrets where id = 1) then
    raise exception 'Einladungscode ungueltig';
  end if;
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),'Mitglied'), 40));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- Automatische Benachrichtigungen ----------
create function public.notify_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Europe/Berlin')::date;
begin
  if tg_op = 'INSERT' then
    insert into public.notifications(kind,title,body,activity_id)
    values ('new','Neue Aktivität', new.title || ' am ' || to_char(new.day,'DD.MM.YYYY'), new.id);
    return new;
  elsif tg_op = 'UPDATE' then
    new.updated_at := now();
    if new.cancelled and not old.cancelled then
      insert into public.notifications(kind,title,body,activity_id)
      values ('cancelled','Aktivität abgesagt', new.title, new.id);
    elsif (new.title,new.description,new.day,new.start_time,new.location,new.maps_url,new.image_url,new.notes,new.cancelled)
      is distinct from
          (old.title,old.description,old.day,old.start_time,old.location,old.maps_url,old.image_url,old.notes,old.cancelled) then
      insert into public.notifications(kind,title,body,activity_id)
      values ('changed','Aktivität geändert', new.title || ' am ' || to_char(new.day,'DD.MM.YYYY'), new.id);
    end if;
    return new;
  else -- DELETE
    if old.day >= today and not old.cancelled then
      insert into public.notifications(kind,title,body)
      values ('cancelled','Aktivität entfällt', old.title);
    end if;
    return old;
  end if;
end $$;

create trigger activity_insert after insert on public.activities
for each row execute function public.notify_activity();
create trigger activity_update before update on public.activities
for each row execute function public.notify_activity();
create trigger activity_delete after delete on public.activities
for each row execute function public.notify_activity();

-- Erinnerung für alles, was morgen stattfindet (wird per Cron aufgerufen)
create function public.create_reminders() returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications(kind,title,body,activity_id)
  select 'reminder','Morgen: ' || a.title,
         coalesce(to_char(a.start_time,'HH24:MI') || ' Uhr ', '') || a.location, a.id
  from public.activities a
  where not a.cancelled
    and a.day = (now() at time zone 'Europe/Berlin')::date + 1
    and not exists (select 1 from public.notifications n
                    where n.activity_id = a.id and n.kind = 'reminder'
                      and n.created_at > now() - interval '20 hours');
$$;

-- ---------- Admin-Aktionen (prüfen die Rolle serverseitig) ----------
create function public.admin_set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Nur für Administratoren'; end if;
  if target = auth.uid() then raise exception 'Die eigene Rolle kann nicht geändert werden'; end if;
  update public.profiles set role = new_role where id = target;
end $$;

create function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Nur für Administratoren'; end if;
  if target = auth.uid() then raise exception 'Du kannst dich nicht selbst entfernen'; end if;
  delete from auth.users where id = target;
end $$;

create function public.admin_set_password(target uuid, new_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Nur für Administratoren'; end if;
  if char_length(new_password) < 8 then raise exception 'Mindestens 8 Zeichen'; end if;
  if exists (select 1 from public.profiles where id = target and role = 'admin' and id <> auth.uid()) then
    raise exception 'Passwörter anderer Admins können nicht gesetzt werden';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')), updated_at = now()
   where id = target;
end $$;

-- Gerät für Push anmelden (ein Gerät gehört immer dem zuletzt angemeldeten Nutzer)
create function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception 'Nicht angemeldet'; end if;
  insert into public.push_subscriptions values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = p_p256dh, auth = p_auth;
end $$;

-- ---------- Grundrechte ----------
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant select on public.app_settings to anon, authenticated;
grant update on public.app_settings to authenticated;
grant select, update on public.app_secrets to authenticated;
grant select on public.profiles to authenticated;
grant update (name, bio, avatar_url, seen_at) on public.profiles to authenticated; -- NICHT role!
grant select, insert, update, delete on public.activities, public.responses, public.availability to authenticated;
grant select on public.notifications to authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant execute on function public.is_member(), public.is_admin(),
  public.admin_set_role(uuid,text), public.admin_delete_user(uuid),
  public.admin_set_password(uuid,text), public.save_push(text,text,text) to authenticated;

-- ---------- Row Level Security ----------
alter table public.profiles           enable row level security;
alter table public.app_settings       enable row level security;
alter table public.app_secrets        enable row level security;
alter table public.activities         enable row level security;
alter table public.responses          enable row level security;
alter table public.availability       enable row level security;
alter table public.notifications      enable row level security;
alter table public.push_subscriptions enable row level security;

create policy p_read   on public.profiles for select to authenticated using (public.is_member());
create policy p_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

create policy s_read   on public.app_settings for select to anon, authenticated using (true);
create policy s_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy sec_read   on public.app_secrets for select to authenticated using (public.is_admin());
create policy sec_update on public.app_secrets for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy a_read  on public.activities for select to authenticated using (public.is_member());
create policy a_admin on public.activities for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy r_read on public.responses for select to authenticated using (public.is_member());
create policy r_own  on public.responses for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());

create policy v_read on public.availability for select to authenticated using (public.is_member());
create policy v_own  on public.availability for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());

create policy n_read on public.notifications for select to authenticated using (public.is_member());

create policy ps_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy ps_del  on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

-- ---------- Bilderspeicher ----------
-- Öffentlich lesbar über die (nicht erratbare) Adresse. Hochladen: Mitglieder nur
-- in den eigenen Ordner, Admins auch in "app" und "activities".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media','media', true, 5242880, array['image/jpeg','image/png','image/webp']);

create policy media_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'media' and public.is_member() and
  ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy media_delete on storage.objects for delete to authenticated using (
  bucket_id = 'media' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy media_select on storage.objects for select to authenticated using (
  bucket_id = 'media' and public.is_member());

-- ---------- Echtzeit ----------
alter publication supabase_realtime add table
  public.profiles, public.app_settings, public.activities,
  public.responses, public.availability, public.notifications;
