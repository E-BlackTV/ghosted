# Ghosted

Ghosted ist eine mobile Web-App für Freunde. Ihr verbindet euch per Einladungslink, vergebt euch Punkte und seht beide den Verlauf. Ein Punkt entspricht einer symbolischen Minute Funkstille. Bei einem negativen Stand hast du Nettigkeitsguthaben. Check-ins und Notizen sind standardmäßig privat. Ein ausdrücklich geteilter Status ist für verbundene Freunde sichtbar.

[Ghosted auf Vercel öffnen](https://ghstd.vercel.app/)

## Lokal starten

```sh
npm ci
npm run dev
```

Für Profile und Einladungen braucht Ghosted einen der unten beschriebenen Online-Speicher.

## Live-Betrieb auf Vercel

Die öffentliche Version speichert Profile, Einladungen, Punkte und Check-ins in einem privaten Vercel-Blob-Speicher in Frankfurt. Geöffnete Boards gleichen sich ungefähr alle fünf Sekunden ab. Über **Profil → Gerät verbinden** erstellt ein bereits angemeldetes Profil einen zehn Minuten gültigen Einmalcode, etwa für den Wechsel vom Browser zur Homescreen-App. Push wird nach einer Punkteänderung an angemeldete Geräte mit erteilter Berechtigung gesendet.

Ein privater Blob-Store liefert `BLOB_READ_WRITE_TOKEN` an das Vercel-Projekt. `VITE_GHOSTED_HOSTED=true` aktiviert diesen Betrieb. `GHOSTED_ROUND_KEY` ist ein zufälliges Server-Geheimnis zum Signieren der Sitzungen.

### Betrieb mit Supabase

Mit den beiden Supabase-Variablen nutzt Ghosted alternativ Auth, PostgreSQL und Realtime von Supabase.


1. Ein eigenes Supabase-Projekt für Ghosted anlegen und mit `supabase link --project-ref <ref>` verbinden.
2. Die Migrationen mit `supabase db push` anwenden. Im Ghosted-Projekt die öffentliche Site URL setzen und E-Mail-Bestätigung ausschalten. Beim Anlegen eines Profils erzeugt die App einen zufälligen Zugangscode und nutzt eine technische E-Mail-Adresse, damit keine persönliche Adresse erforderlich ist.
3. `VITE_SUPABASE_URL` und `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel hinterlegen. Für lokale Entwicklung die gleichen zwei Werte in `.env.local` setzen.
4. Über das verknüpfte Vercel-Projekt mit `vercel deploy --prod` veröffentlichen.

Supabase Realtime aktualisiert Freunde, Punkte und geteilte Stimmungen im geöffneten Board. Die App synchronisiert außerdem beim Zurückkehren in den Vordergrund. Einladungslinks sind sieben Tage gültig und nach der ersten Annahme an das neue Profil gebunden. Der Zugangscode ist für die Anmeldung auf einem neuen Gerät erforderlich.

Systembenachrichtigungen verwenden in beiden Betriebsarten einen VAPID-Schlüssel. Die zugehörigen Variablennamen stehen in `.env.example`. `GHOSTED_VAPID_SUBJECT` ist die öffentliche HTTPS-Adresse der App. Der private VAPID-Schlüssel und der Supabase-Server-Schlüssel gehören ausschließlich in die Vercel-Serverumgebung. Die App fragt erst beim Einschalten im Profil nach der Berechtigung. Auf iOS öffnest du Ghosted dafür als Homescreen-App. [Web Push auf iOS](https://webkit.org/blog/13878/)

## Tests

```sh
npx playwright install webkit
npm test          # WebKit und installiertes Chrome
npm run test:db   # benötigt initdb, pg_ctl, psql und Python 3
```

Die Browsertests emulieren die beiden Handy-Größen und prüfen den Einstieg und die PWA-Ressourcen. Der Live-Test deckt Einladung, Verlauf und Check-in ab. Der Datenbanktest nutzt eine temporäre PostgreSQL-Instanz mit einer kleinen Auth-Testumgebung. Er prüft mehrere Benutzer, Datenrechte, die erneute Annahme eines Links und doppelte Punkte-Anfragen.

Der Live-Test braucht eine eingerichtete Instanz. Er legt zwei Testprofile an. Mit `GHOSTED_TEST_HOSTED=1` prüft er auch die Gerätecodes und die Behandlung einer unterbrochenen Sitzung. Im Supabase-Betrieb kann der Test seine Profile mit `GHOSTED_TEST_SUPABASE_URL` und `GHOSTED_TEST_SUPABASE_SECRET` anschließend löschen.

```sh
GHOSTED_TEST_LIVE_URL=https://deine-test-instanz.example npm run test:live
```
