# Letztes Herz – die Nintendo-Quizshow

Eine Multiplayer-Quizshow für Freundesrunden im Discord-Call: Der Host steuert alles über ein privates Panel,
alle anderen sehen eine gemeinsame Streamview mit Kameras, Herzen und Quizfeldern.

**Spielprinzip:** Pro Spiel gibt es eine Kategorie (z. B. *Mario Kart 8 Deluxe – Charaktere*). Reihum nennt jede Person
einen passenden Begriff. Richtig → das Feld wird aufgedeckt. Falsch oder doppelt → ein Herz weg. Wer keine Herzen mehr hat,
ist raus. Wer am längsten durchhält, gewinnt das Spiel. Nach allen Spielen gibt es eine Gesamtwertung.

## Ansichten

| Adresse | Für wen | Inhalt |
|---|---|---|
| `/` | Host | Show erstellen |
| `/host/CODE` | nur Host (gleicher Browser) | Steuerpult: Antworten werten, Herzen/Punkte, Countdown, Reihenfolge, Einstellungen |
| `/stream/CODE#k=…` | Host für OBS / Bildschirmfreigabe | Öffentliche Spieloberfläche (1920×1080), keine Lösungen |
| `/join/CODE` | Teilnehmer | Name eingeben, Kamera freigeben, beitreten |
| `/play/CODE` | Teilnehmer | exakt die Streamview + kleine ausblendbare Leiste (Kamera, Bereit, Vollbild) |

## Tastenkürzel im Host-Panel

| Taste | Aktion |
|---|---|
| Tippen + **Enter** | Antwort suchen (auch deutsche/alternative Namen) und als richtig werten |
| **/** | Suchfeld fokussieren |
| **F** | Falsch (−1 Herz) |
| **S** | Spieler überspringen |
| **Leertaste** | Countdown starten / stoppen |
| **R** | Countdown zurücksetzen |
| **P** | Pause |
| **Strg+Z** | Letzte Aktion rückgängig |

## Lokal starten (Windows, macOS, Linux)

Voraussetzung: [Node.js 22](https://nodejs.org/) (LTS).

```bash
npm install
npm run build
npm start
```

Dann <http://localhost:3000> öffnen. Für Freunde im Internet brauchst du einen öffentlichen Link (siehe Hosting).
Entwicklung mit Hot-Reload: `npm run dev` → <http://localhost:5173>.

> Kameras funktionieren im Browser nur über **HTTPS** oder `localhost`. Ein gehosteter Link (Render) hat automatisch HTTPS.

## Kostenlos hosten mit Render

Render bietet kostenlose Web-Services mit WebSocket-Unterstützung. Einschränkung im Free-Tarif: Nach 15 Minuten ohne
Besucher schläft die Instanz ein; der erste Aufruf dauert dann ca. 1 Minute. Während gespielt wird, hält die Seite die
Instanz selbst wach. Laufende Sessions gehen beim Einschlafen/Neustart verloren – also einfach kurz vor dem Spielen die Seite öffnen.

1. Auf <https://render.com> mit GitHub anmelden.
2. **New → Blueprint** wählen und dieses Repository auswählen. Render liest `render.yaml` und legt den Dienst `letztes-herz` an.
3. Bei den Variablen `CF_TURN_KEY_ID` / `CF_TURN_API_TOKEN` darfst du erstmal nichts eintragen (optional, siehe unten).
4. **Apply** → nach dem Build bekommst du eine Adresse wie `https://letztes-herz.onrender.com`.
5. Jeder Push auf `main` wird automatisch neu deployt.

Alternative ohne Blueprint: **New → Web Service**, Build Command `npm ci --include=dev && npm run build`, Start Command `npm start`,
Health Check `/api/health`, Instance Type *Free*. Ein `Dockerfile` liegt ebenfalls bei (z. B. für Koyeb oder einen eigenen Server).

### Kameras über verschiedene Internetanschlüsse (TURN)

Kameras laufen direkt zwischen den Browsern. Viele deutsche Anschlüsse (z. B. DS-Lite bei Kabel, Mobilfunk) lassen solche
Direktverbindungen aber nicht zu. Dann springt ein **TURN-Server** als Vermittler ein.

* **Standard (ohne Einrichtung):** Der öffentliche *Open Relay* von Metered (kostenlos, 20 GB/Monat, mit allen Nutzern geteilt).
  Gut zum Testen, aber ohne Garantie.
* **Metered Open Relay mit eigenem Gratis-Konto:** auf metered.ca registrieren, App anlegen, dann `METERED_APP` (der Teil vor `.metered.live`) und `METERED_API_KEY` in Render eintragen.
* **Empfohlen für Spielabende: Cloudflare Realtime TURN** (1.000 GB/Monat kostenlos): Im Cloudflare-Dashboard unter
  *Realtime → TURN* einen Key anlegen und `CF_TURN_KEY_ID` sowie `CF_TURN_API_TOKEN` in Render unter *Environment* eintragen.
* Eigener TURN-Server: `TURN_URLS` (kommagetrennt), `TURN_USERNAME`, `TURN_CREDENTIAL` oder `TURN_SECRET_HOST` + `TURN_SECRET` (coturn mit `use-auth-secret`).

Im Host-Panel steht bei jedem Teilnehmer, ob die Videoverbindung zu dir steht („Video: verbunden“ / „fehlgeschlagen“). Der Button **Verbindungstest** (Host-Panel und Teilnehmer-Leiste) zeigt zusätzlich, ob der Vermittler erreichbar ist und ob Bilder ankommen.

Test des Vermittler-Pfads: `ICE_RELAY_ONLY=1` erzwingt, dass alle Videos über TURN laufen.

**Rausgeflogen?** Einfach die Seite neu laden. Klappt das nicht (anderes Gerät, Browser-Daten gelöscht), den Einladungslink öffnen
und **denselben Namen** eingeben: Man übernimmt den alten Platz mit Herzen, Punkten und Reihenfolge.

## Ablauf einer Show

1. Startseite → Namen eingeben → **Neue Show erstellen**. Du landest im Host-Panel.
2. **Einladungslink kopieren** und an deine Freunde schicken. Sie geben ihren Namen ein, geben optional die Kamera frei und tauchen in deiner Lobby auf.
3. **Streamview öffnen** (neuer Tab) → mit **F** in den Vollbildmodus oder als Browserquelle (1920×1080) in OBS einbinden.
4. Einstellungen wählen (Herzen, Anzahl Spiele, Kategorie pro Spiel, Countdown, Punkte, Wertung) → **Show starten**.
5. Pro Antwort: Feld anklicken bzw. tippen + Enter (= richtig) oder **F** (= falsch). Countdown nur bei Bedarf mit der Leertaste.
6. Ist die Runde vorbei (keine Herzen mehr oder alles genannt), bleibt das Brett im Stream stehen. Der Host kann noch Felder anklicken, um sie aufzudecken, und zeigt dann mit **Ergebnis zeigen** die Punkteübersicht. Danach **Nächstes Spiel starten**, nach dem letzten Spiel **Gesamtwertung zeigen**.

## Kategorien

| Kategorie | Felder | Stand |
|---|---|---|
| Mario Kart 8 Deluxe – Charaktere | 50 | inkl. Booster-Streckenpass (Welle 6) |
| Mario Kart World – Charaktere | 50 | Basisspiel (24 Fahrer + 26 NPC-Fahrer) |
| Super Smash Bros. Ultimate – Kämpfer | 86 | alle 89 Kämpfer; Pokémon-Trainer und Pyra/Mythra je als ein Feld |
| Mario – Power-ups & Items | 60 | Power-ups aus den Jump'n'Runs + bekannte Mario-Kart-Items |

Die Listen liegen in `shared/categories/*.ts`. Jedes Feld hat `id`, `name` (geläufigste Bezeichnung) und optional `alt`
(deutsche/englische Varianten für die Suche im Host-Panel). Eine neue Kategorie = neue Datei + Eintrag in `shared/categories/index.ts`
+ Bilder in `public/assets/<kategorie>/<id>.png`. Fehlt ein Bild, zeigt die Oberfläche einen klar erkennbaren Platzhalter.

Herkunft der Bilder: siehe [ASSETS.md](ASSETS.md).

## Tests

```bash
npm test            # Spiel-Engine (Vitest)
npx playwright install chromium   # einmalig
npm run test:e2e    # Browser-Tests mit mehreren simulierten Teilnehmern, Fake-Kameras und Sicherheitstests
```

Die Browser-Tests decken ab: Session erstellen, Einladungslink, mehrere Teilnehmer, Namen, Kameraübertragung per WebRTC
(inkl. Neuladen und Netzwerkabbruch), richtige/falsche/doppelte Antworten, Herzen, Überspringen Ausgeschiedener, synchronen Countdown,
Rückgängig, Punkte, Spielwechsel, Gesamtwertung, Reset, sowie Sicherheit (keine Host-Befehle für Teilnehmer, gefälschte Tokens,
keine Lösungen in Streamview/Netzwerk/JS-Bundle, ungültige Einladungen, gesperrte Tokens nach dem Entfernen).

Technische Details: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Rechtliches

Inoffizielles Fan-Projekt ohne Verbindung zu Nintendo. Namen und Bilder von Nintendo-Figuren und -Items sind Eigentum ihrer
jeweiligen Rechteinhaber und werden hier nur für eine private, nicht-kommerzielle Spielrunde verwendet.

## Kategorie-Designs

Jede Kategorie hat in der Streamview einen eigenen Farbton (Hintergrund, Kopfband, verdeckte Felder). Die Themes stehen in `src/styles/stage.css` unter `.stage-root[data-theme="<kategorie-id>"]` und setzen nur die `--t-*`-Variablen. Für eine neue Kategorie (z. B. Zelda) reicht ein weiterer Block mit derselben ID; ohne Block gilt das Standard-Design.

## Kameras über verschiedene Netze (TURN, kostenlos)

Klappt die direkte Verbindung nicht, läuft das Video über einen TURN-Server. Zwei kostenlose Anbieter mit 1000 GB pro Monat:

- **ExpressTURN** (am einfachsten, nur E-Mail): Nach der Anmeldung im Dashboard Server, Benutzername und Passwort ablesen und in Render unter *Environment* eintragen: `TURN_URLS` (z. B. `relay1.expressturn.com:3478`, das `turn:` wird automatisch ergänzt), `TURN_USERNAME`, `TURN_CREDENTIAL`.
- **Cloudflare Realtime TURN**: Im Cloudflare-Dashboard unter *Realtime → TURN* einen Schlüssel anlegen und `CF_TURN_KEY_ID` und `CF_TURN_API_TOKEN` eintragen.

Danach im Spiel über das V-Menü „Verbindungstest“ öffnen: „Vermittler (TURN)“ sollte ✓ zeigen.

## Eigene Kategorien (private Seite)

Unter `/admin#key=<ADMIN_KEY>` lassen sich eigene Kategorien anlegen: Name, Farbton und beliebig viele Felder mit Namen,
optionalen Alternativen (nur für den Host) und Bild. Bilder werden im Browser auf höchstens 480 px verkleinert.
Die Kategorien erscheinen im Host-Panel unter „Eigene Kategorien“. Der Schlüssel wird nach dem Öffnen aus der Adresszeile entfernt
und nur auf dem Gerät gespeichert.

Umgebungsvariablen (Render → Environment):

| Variable | Zweck |
| --- | --- |
| `ADMIN_KEY` | Pflicht. Langes, zufälliges Passwort für die Admin-Seite. Ohne ist die Seite gesperrt. |
| `GITHUB_TOKEN` | Empfohlen. Fine-grained Personal Access Token nur für dieses Repo mit „Contents: Read and write“. Die Kategorien landen im Branch `eigene-kategorien` (nicht `main`, also kein Neu-Deploy beim Speichern) und werden beim Start von dort geladen. |
| `GITHUB_REPO` | Optional, Standard `nick14d/nintendo-quizshow`. |
| `CUSTOM_BRANCH` | Optional, Standard `eigene-kategorien`. |
| `CUSTOM_DIR` | Ohne Token: lokaler Ordner (Standard `./data`). Auf Render geht er bei jedem Neustart verloren. |
