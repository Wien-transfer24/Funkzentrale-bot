# Funkzentrale-Bot

Automatischer Auftrags-Verteiler per Telegram. Kostet 0 € pro Nachricht — die einzigen
laufenden Kosten sind das Hosting (siehe Schritt 4).

## Was er kann

- Du legst per Chat-Befehl `/neuerauftrag` einen Auftrag an (Kunde, Kategorie
  Business/Van/First Class, Datum, Zeit, Abholort, Zielort, Flug, Hinweis).
- Der Bot schickt ihn automatisch an **alle verknüpften Fahrer der passenden Kategorie**
  gleichzeitig, mit Annehmen/Ablehnen-Buttons.
- Wer zuerst auf **Annehmen** tippt, bekommt den Auftrag. Die anderen sehen sofort
  "bereits vergeben".
- Antwortet **niemand innerhalb 1 Minute**, bekommst du eine Nachricht mit der Option,
  erneut an dieselbe oder an alle Kategorien zu senden.
- Zieht ein Fahrer eine Zusage später zurück, geht der Auftrag automatisch wieder an die
  übrigen Fahrer — an diesen einen Fahrer wird er für diesen Auftrag nicht mehr geschickt.
- **45 Minuten vor Abholzeit** bekommt der zugewiesene Fahrer automatisch eine
  Ja/Nein-Frage "Bist du unterwegs?" — du wirst über die Antwort informiert.
- Sobald ein Auftrag vergeben ist, bekommst du einen Button **"📅 Zum Kalender
  hinzufügen"**, der Google Calendar mit allen Daten vorausgefüllt öffnet.

## Einrichtung (einmalig)

### 1. Bot bei Telegram anlegen (2 Minuten, kostenlos)
1. Öffne Telegram, suche **@BotFather**, schreib ihm `/newbot`.
2. Vergib einen Namen (z. B. "Wien Transfer Funkzentrale") und einen Nutzernamen, der
   auf `bot` enden muss (z. B. `WienTransferFunkBot`).
3. Du bekommst ein **Token** wie `123456789:AAExample...` — kopieren.

### 2. Projekt vorbereiten
1. Entpacke dieses Projekt auf deinem Rechner.
2. Kopiere `.env.example` zu `.env` und trage ein:
   - `TELEGRAM_BOT_TOKEN` = das Token von Schritt 1
   - `ADMIN_SETUP_CODE` = ein von dir frei erfundenes Codewort (nur du kennst es)

### 3. Lokal testen (optional, aber empfohlen)
```
npm install
npm start
```
Wenn "Funkzentrale-Bot läuft als @DeinBotName" erscheint, funktioniert es.
Schreib dem Bot in Telegram `/admin DEIN_CODEWORT` — du bist jetzt Disponent.

### 4. Dauerhaft online stellen (damit er auch läuft, wenn dein PC aus ist)
Der Bot muss rund um die Uhr laufen. Günstige Optionen (ca. 5–10 €/Monat, unabhängig
vom Auftragsvolumen):
- **Railway.app** – einfachstes Deployment, GitHub-Repo verbinden oder Projekt hochladen,
  Umgebungsvariablen aus `.env` eintragen, fertig.
- **Render.com** – ähnlich einfach, "Background Worker" wählen (kein Webserver nötig,
  der Bot läuft per Polling).

Wichtig: Bei beiden musst du `TELEGRAM_BOT_TOKEN` und `ADMIN_SETUP_CODE` als
Umgebungsvariablen im Dashboard eintragen (nicht die `.env`-Datei hochladen).

### 5. Dich selbst als Disponent anmelden
Nach dem Deployment: Schreib deinem Bot in Telegram `/admin DEIN_CODEWORT`.

### 6. Fahrer anlegen
1. Im Bot-Chat: `/fahrer_hinzufuegen`
2. Name, Kategorie (Button), Kennzeichen eingeben.
3. Der Bot gibt dir einen persönlichen Link (`t.me/DeinBot?start=XXXXX`).
4. Diesen Link schickst du dem Fahrer **einmalig per WhatsApp**. Sobald er ihn antippt
   und "Start" drückt, ist er automatisch verknüpft und bekommt ab sofort passende
   Aufträge direkt im Bot.

## Befehle im Überblick (nur für dich als Disponent)

| Befehl | Zweck |
|---|---|
| `/neuerauftrag` | Neuen Auftrag anlegen und automatisch verteilen |
| `/fahrer_hinzufuegen` | Neuen Fahrer anlegen |
| `/fahrerliste` | Alle Fahrer mit Status anzeigen |
| `/auftraege` | Offene und vergebene Aufträge anzeigen |
| `/abbrechen` | Laufende Eingabe abbrechen |

## Grenzen, die du kennen solltest

- Fahrer müssen einmalig Telegram installieren (kostenlos, wie WhatsApp) und den
  Link antippen.
- Der Bot läuft nur, solange der Server (Railway/Render) online ist — bei den
  empfohlenen Anbietern ist das mit "Always On" der Fall.
- Die automatische Kalendereintragung ist ein Ein-Klick-Link (Google Calendar öffnet
  sich vorausgefüllt) — keine vollautomatische stille Eintragung ohne deine Bestätigung,
  das würde eine zusätzliche Google-Kontoanbindung mit OAuth erfordern.
