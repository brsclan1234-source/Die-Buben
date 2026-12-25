# Einrichtung und Veröffentlichung

Du brauchst: einen Computer, ein kostenloses Supabase-Konto, ein kostenloses GitHub-Konto. Plane etwa 30–45 Minuten ein.
(Menünamen bei Supabase und GitHub ändern sich gelegentlich.)

## 1. Supabase-Projekt anlegen
1. https://supabase.com → anmelden → **New project**.
2. Name frei wählen, Datenbank-Passwort erzeugen und sicher speichern, Region **Frankfurt** (oder eine andere in der EU).

## 2. Datenbank einrichten
1. Links **SQL Editor** → **New query**.
2. Kompletten Inhalt von `supabase/schema.sql` einfügen → **Run**. Erwartet: „Success“. Nur einmal ausführen.

## 3. Anmeldung einstellen
**Authentication → Sign In / Providers → Email**: aktiviert lassen, **Confirm email ausschalten**, speichern.
(Sonst braucht es einen eigenen E-Mail-Versand. Fremde kommen trotzdem nicht rein, weil der Einladungscode Pflicht ist.)

## 4. Verbindung eintragen
1. In Supabase: **Project Settings → API Keys** (Adresse auch über den Knopf **Connect**).
2. `config.js` mit einem Texteditor öffnen:
   - `SUPABASE_URL`: deine Projekt-Adresse `https://….supabase.co`
   - `SUPABASE_KEY`: der **Publishable key** (`sb_publishable_…`)
3. **Niemals** den Secret key / service_role eintragen.

## 5. Online stellen (GitHub Pages)
1. https://github.com → **New repository** → Name z. B. `gruppe` → **Public** → Create.
2. **uploading an existing file** → den *Inhalt* des Ordners `gruppen-app` hineinziehen (nicht den Ordner selbst), `index.html` muss ganz oben liegen → **Commit changes**.
3. **Settings → Pages** → Source **Deploy from a branch** → Branch `main`, Ordner `/ (root)` → Save.
4. Nach 1–2 Minuten steht dort dein Link, z. B. `https://deinname.github.io/gruppe/`.

Im öffentlichen Repository steht nichts Geheimes: Der Publishable key ist für den Browser gedacht, den Schutz übernimmt die Datenbank.

## 6. Dich zum Administrator machen
1. Code anzeigen (SQL Editor): `select invite_code from app_secrets;`
2. Deinen Link öffnen → **Konto erstellen** (mit diesem Code).
3. SQL Editor (deine E-Mail einsetzen):
   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'DEINE@EMAIL.DE');
   ```
4. App neu laden → unten erscheint **Admin**.

## 7. Freunde einladen
**Admin → Einladungslink & Code → Link teilen.**
- Android (Chrome): Menü ⋮ → **App installieren** / Zum Startbildschirm.
- iPhone: Link in **Safari** öffnen → Teilen → **Zum Home-Bildschirm**. Danach in der App neu anmelden.

Stelle Name und Logo (**Admin → Design anpassen**) am besten **vor** dem Verschicken ein: Bereits installierte Symbole übernehmen Änderungen oft nicht.

## 8. Erinnerungen und Push (optional)
Ohne diesen Schritt erscheinen neue, geänderte und abgesagte Aktivitäten unter der 🔔 in der App, aber ohne Erinnerungen und ohne Meldung aufs Handy.

**Nur Erinnerungen (in der App):** im SQL Editor die ersten beiden `create extension`-Zeilen und den Block `erinnerungen` aus `supabase/cron.sql` ausführen.

**Zusätzlich Push:**
1. `https://DEIN-LINK/vapid.html` öffnen → Schlüssel erzeugen. Beide notieren.
2. `config.js`: `VAPID_PUBLIC` eintragen und die Datei bei GitHub ersetzen.
3. Ein langes zufälliges Kennwort ausdenken (= `CRON_SECRET`, nur Buchstaben und Ziffern).
4. Supabase **Edge Functions → Deploy a new function → Via Editor**, Name exakt `send-push`, Inhalt von `supabase/functions/send-push/index.ts` einfügen → Deploy.
5. In den Einstellungen der Funktion **Verify JWT ausschalten**.
6. **Edge Functions → Secrets** anlegen: `CRON_SECRET`, `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` (`mailto:deine@email.de`).
7. In `supabase/cron.sql` die Projekt-Adresse und das Kennwort ersetzen → im SQL Editor ausführen.
8. Jede Person: in der installierten App **Profil → Push → Aktivieren** (iPhone ab iOS 16.4).

## 9. Abschlusstest (mit zwei Handys)
- [ ] Zweite Person registriert sich über den Link und sieht **kein** Admin-Menü
- [ ] Neue Aktivität erscheint beim anderen ohne Neuladen
- [ ] Zu-/Absage ist beim Admin sichtbar
- [ ] Kalendereintrag erscheint bei beiden
- [ ] Profilbild und Aktivitätsfoto laden hoch
- [ ] (Push) Neue Aktivität meldet sich innerhalb von 1–2 Minuten

## Gut zu wissen
- **Pause im Gratis-Tarif:** Bei sehr wenig Nutzung über eine Woche pausiert Supabase das Projekt. Daten bleiben erhalten; im Dashboard wieder starten.
- **Keine automatischen Backups** im Gratis-Tarif.
- **Bilder** sind über ihre (nicht erratbare) Adresse ohne Anmeldung abrufbar.
- **Person entfernt?** Danach den Einladungscode ändern.
- **Datenschutz:** Du verwaltest Daten anderer. Sag deinen Leuten, was gespeichert wird; für einen größeren oder öffentlichen Kreis brauchst du eine Datenschutzerklärung.
- **App ändern:** Datei bei GitHub ersetzen; nach einigen Minuten lädt die App die neue Version.

## Aufbau
| Datei | Inhalt |
|---|---|
| `index.html`, `style.css` | Grundgerüst und Design |
| `app.js` | Anmeldung, Daten, Echtzeit, Start, Aktivitäten, Profil |
| `calendar.js` | Verfügbarkeitskalender |
| `admin.js` | Adminbereich |
| `service-worker.js`, `manifest.json` | Installation, Offline-Start, Push |
| `supabase/schema.sql` | Datenbank und Rechte |

**Datenbank:** `profiles` (Name, Bild, Rolle) · `activities` · `responses` (Person × Aktivität) · `availability` (Person × Tag) · `notifications` · `push_subscriptions` · `app_settings` (Design) · `app_secrets` (Einladungscode)

Drittanbieter-Dateien: supabase-js (MIT), Schriften Inter, Nunito, Poppins, Merriweather, Playfair Display (SIL OFL).
