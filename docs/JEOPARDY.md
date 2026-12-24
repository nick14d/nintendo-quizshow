# Jeopardy – Architektur

Jeopardy ist ein zweiter Spielmodus innerhalb derselben Show-Session wie „Letztes Herz“. Es gibt keine zweite
App, keine zweite Lobby und keine zweite Kamera- oder Socket-Verbindung.

## Was wiederverwendet wird

| Bereich | Wiederverwendet | Neu für Jeopardy |
|---|---|---|
| Session, Einladungslink, Teilnehmer, Rejoin, Kick | `server/app.ts`, `Game.players` | – |
| Echtzeit | dieselbe Socket.IO-Verbindung, `state` / `hostState` | `jeopardy:buzz` (nur Teilnehmer), Host-Befehle `j*` |
| Rechte | `io.use`-Handshake (Host-Token, Stream-Key, Spieler-Token) | Boards zusätzlich mit `ADMIN_KEY` (wie die Admin-Seite) |
| Kameras | WebRTC-Mesh (`useMediaMesh`), `CameraTile` | – |
| Speicher | GitHub-Branch / lokaler Ordner aus `server/customCategories.ts` | Pfade `jeopardy/…` im selben Speicher |
| Design | Farben, Schriften, Radien, `StageScaler` (1920×1080), Seitenleiste, Kamerareihe | Brett, Fragenansicht, Buzzer |
| Host-Oberfläche | `HostPage` (Kopfzeile, Kamera, Einladung, Streamview-Link) | Launcher unten rechts, Unterseiten `/host/:code/jeopardy…` |

## Bausteine

```
shared/jeopardy.ts        Typen, Grenzen, Design-Vorlagen, Vollständigkeitsprüfung (Server + Client)
server/storage.ts         gemeinsamer Datei-Speicher (GitHub-Branch oder Ordner), aus customCategories ausgelagert
server/jeopardyBoards.ts  Board-Vorlagen + Medien: Validierung, Speichern, Duplizieren, Löschen, Ergebnisse
server/jeopardy.ts        Spiel-Engine einer laufenden Jeopardy-Runde (rein, ohne Netzwerk, unit-getestet)
src/jeopardy/*            Host-Verwaltung, Editor, Host-Pult, Bühne (Stream/Teilnehmer), Buzzer
```

### Vorlage ≠ Spielstand
Beim Start wird das Board **kopiert** (`structuredClone`) und in der Session-Engine eingefroren. Änderungen im
Editor wirken erst beim nächsten Start; ein laufendes Spiel verändert die Vorlage nie.

### Datenmodell (Vorlage)
`Board { id, title, design, categories[], createdAt, updatedAt }`
`Category { id, title, color?, image? , questions[] }` – Zeile *i* jeder Kategorie bildet die Punktreihe.
`Question { id, value, question, answer, alt[], explanation?, hint?, source?, image?, video?, audio? }`
Medien liegen getrennt unter `jeopardy/media/<zufällige id>.<ext>` und werden per Inhalts-Hash dedupliziert
(gleiche Datei = gleiche Medien-ID, auch über Boards hinweg). Nicht mehr referenzierte Medien räumt das Speichern auf.

### Spielstand (pro Session)
`phase: board | question | final`, `played` (Feld → Ergebnis), `scores` (Spieler → Punkte, getrennt von den
Herz-Punkten), `buzzer: locked | open`, `buzzOrder` (Server-Reihenfolge), `answering`, `wrongIds` (für diese Frage
gesperrt), `revealed`, `lastJudgement`, Verlauf, Undo-Stapel (Snapshots wie bei Letztes Herz).

## Rechte und Geheimhaltung
* Board-API (`/api/jeopardy/*`) nur mit `X-Admin-Key`. Teilnehmer können sich zwar eine eigene Show erstellen,
  kommen damit aber nicht an Nicks Boards.
* Starten eines Boards ist ein Host-Befehl **plus** Admin-Key.
* `PublicState.jeopardy` enthält Fragentext/Medien nur für die gerade geöffnete Frage und die Antwort erst nach
  dem Aufdecken. Unbenutzte Felder enthalten nur Kategorie + Punktwert. Lösungen gehen nur über `hostState`.
* Medien-URLs sind zufällige IDs, die erst mit der geöffneten Frage bekannt werden.
* Buzzer: nur Rolle `player`, nur bei offenem Buzzer, nur einmal pro Freigabe, gesperrt nach falscher Antwort.
  Der Server entscheidet über die Reihenfolge (Eingangsreihenfolge im Node-Prozess), Client-Zeitstempel zählen nicht.

## Abgrenzung zu Letztes Herz
* `PublicState.mode` = `herz` | `jeopardy`. Bühne und Teilnehmeransicht wählen danach die Darstellung; im Modus
  `herz` wird exakt der bisherige Code ausgeführt.
* Jeopardy startet nur, wenn bei Letztes Herz keine Runde läuft; umgekehrt kann Letztes Herz nicht starten,
  solange Jeopardy aktiv ist. Herzen, Punkte und Ergebnisse von Letztes Herz werden nicht angefasst.

## Spielregel: Zug reihum und Klauen (seit 06.12.2026)

- Reihum in Beitrittsreihenfolge: Wer am Zug ist, wählt ein Feld (der Host klickt es an) und antwortet sofort, ohne Buzzer.
- Richtig: volle Punkte. Falsch: volle Punkte Abzug, danach ist der Buzzer automatisch für alle anderen frei.
- Falsch bei der eigenen Frage kostet die Hälfte des Feldwerts (500er: −250).
- Klauen: Wer jetzt zuerst buzzert, antwortet für die halben Punkte (gerundet). Falsch kostet ebenfalls die Hälfte, danach dürfen die Übrigen weiter buzzern.
- Ist das Feld gespielt (richtig, aufgedeckt oder übersprungen), geht der Zug an die Person nach der, die gewählt hat. Eine zurückgelegte, noch unbewertete Frage behält den Zug.
- Der Host kann den Zug von Hand setzen („Am Zug“ im Punkte-Panel) und das Antwortrecht weiterhin manuell vergeben.

## Mehrere Boards und doppelte Punkte (seit 10.12.2026)

- Das Spiel endet nie von selbst. Vom Brett aus (und auch noch nach dem Endstand) kann der Host im Pult unter „Nächstes Board“ ein beliebiges vollständiges Board wählen und weiterspielen.
- Die Punkte bleiben stehen, das neue Brett beginnt frisch. Mit „Doppelte Punkte“ (Standard an) werden alle Punktwerte des neuen Boards verdoppelt, damit gelten auch Klauen und Abzug doppelt.
- Die Streamview zeigt „Runde N“ und „Doppelte Punkte“. Der Wechsel lässt sich rückgängig machen. „Neues Spiel“ startet wieder mit dem ersten Board.

## Items (seit 16.12.2026, Nicks Regeln)
- Pro Spiel (Board + Doppelte-Punkte-Board) höchstens 5 der 10 Items, je Feld eins (Editor). Name, Beschreibung, Bild sind auf der Board-Seite änderbar, die Wirkung steht in `server/jeopardy.ts` (`useItem`, `judge`, `open`).
- Richtig auf Item-Feld: Item in den Slot (nur die Person sieht welches, andere und Streamview "?"). Schon eins: Behalten/Tauschen, das andere fliegt ausgegraut ans Feld. Niemand richtig: Item fliegt raus. Jedes Item nur einmal.
- Einsetzen: eigenen Slot anklicken. Ziel Spieler: alles außer Kameras dunkel, Kamera anklicken. Ziel Feld (Tintenmine): Feld anklicken.
- Bowser: Ziel geheim; nächste vom Ziel gewählte Frage nur halber Gewinn, Abzug bleibt normal (Nick 16.12.), schwarzer Bildschirm "Halbe Punkte".
- 1-UP: eigene offene Frage, vor der Antwort; erster Fehler kostet nichts, Klauen erst nach dem zweiten.
- Doppelkirsche / Superstern: am Zug vor Feldwahl, persönlich (bei Boo-Hoo bleiben sie beim Abgebenden). Kirsche: richtig doppelt, falsch normal. Stern: kein Abzug.
- Kettenhund: Ziel geheim; beginnt dessen Zug, läuft er über 2 offene Felder zu einem zufälligen, beißt zu, Frage öffnet automatisch.
- Auge der Wahrheit: am Zug; Host klickt das genannte Feld, nur die Person und die Streamview sehen die Frage (ohne Antwort). Genau ein Feld.
- Blitz: trifft jeden (auch den Einsetzenden). Falsch kostet doppelt, auch beim Klauen. Getroffene können keine Items nutzen und sind kein Ziel. Gelöst erst, wenn die Person ihre eigene Frage beantwortet.
- Boo-Hoo: eigene offene Frage an anderen Spieler; der bekommt Punkte/Abzug; Abgebender darf nicht klauen; Zug geht danach normal weiter. Nicht auf Tintenminen. Bowser-Halbierung bleibt an der Frage.
- Luma: Host gibt Feldern einen Luma-Tipp (beide Boards). Nach Einsatz leuchten Luma-Felder und zeigen den Tipp an der Frage, für den Rest des Spiels.
- Tintenmine: nur Leger und Streamview sehen sie; wer das Feld wählt, hat 10 s (Nick 17.12., vorher 15 s) (großer Timer), dann "Zeit!", der Host bewertet.
- Host-Timer: 5/10/15/20 s an jeder offenen Frage.
- Abzug bei Falsch: immer die Hälfte des Feldwerts (auch beim Klauen, wo auch der Gewinn halb ist).

## Countdown-Felder (seit 22.12.2026, Nicks Idee)

Ein Feld hat eine Art: normale Frage, **Hinweise** (5 Wörter) oder **Pixelbild** (Bild wird in 5 Stufen schärfer). Einstellbar pro Feld oder für eine ganze Kategorie (`JQuestion.clue`, `shared/jeopardy.ts`).

- Alle dürfen buzzern, egal wer das Feld gewählt hat. Kein Vorteil für den Wähler, kein Klauen.
- Die Zahl auf dem Brett ist nur ein Köder. Es zählen 500, 400, 300, 200, 100 (Doppelte-Punkte-Board: verdoppelt), je nachdem, in welcher Stufe gebuzzert wird. In der Streamview verrät vorher nichts, dass es ein Countdown-Feld ist.
- Seit 24.12.2026 steuert der Host alles selbst, nichts kommt automatisch: "Balken starten / pausieren / fortsetzen" (Taste B) und jeden Hinweis oder jede Pixelstufe einzeln (Tasten 1 bis 5, H = nächster, noch ein Klick verbirgt wieder). Beides ist unabhängig voneinander, die Punkte hängen nur am Balken.
- Der Start des Balkens gibt den Buzzer frei. Pausieren hält nur die Punkte an, der Buzzer bleibt frei. Tempo pro Stufe 5, 8 oder 12 s (Balken 25, 40 oder 60 s).
- Buzzern hält den Balken an. Richtig: Punkte der Stufe. Falsch: halbe Punkte der Stufe Abzug, Person oder Team für dieses Feld gesperrt, die anderen dürfen gleich wieder buzzern. Der Balken steht, bis der Host ihn fortsetzt.
- Balken leer: Buzzer zu. Host löst auf oder gibt den Buzzer noch einmal für 100 frei.
- Pause, "Brett zeigen", Sperren und manuelles Antwortrecht halten den Balken an. Rückgängig stellt ihn angehalten wieder her.
- Pixelbild: Regler "Schärfe" (0,5× bis 2,5×) vervielfacht die Klötzchen aller fünf Stufen, pro Feld oder für eine ganze Pixelbild-Kategorie.
- Der Balken wechselt mit dem Rest von Grün über Gelb nach Rot (`barColor`).
- Geheimhaltung: Ein Hinweis oder eine Pixelstufe geht erst an Spieler und Stream, wenn der Host sie zeigt. Die Stufen sind winzige Bilder, die der Editor berechnet (`src/jeopardy/pixelate.ts`). Das echte Bild gibt es erst beim Auflösen.

| Item | Auf einem Countdown-Feld |
|---|---|
| Bowser, Doppelkirsche, Superstern | Wirken nicht und bleiben für die nächste normale Frage erhalten |
| 1-UP, Boo-Hoo | Nicht einsetzbar, Item bleibt im Slot |
| Kettenhund | Darf das Feld wegschnappen und ist verbraucht, danach buzzern trotzdem alle |
| Auge der Wahrheit | Zeigt, dass es ein Countdown-Feld ist, dazu nur ersten Hinweis oder gröbste Pixelstufe |
| Blitz | Falsch kostet das Doppelte (bei 500 also 500), bleibt bis zur eigenen normalen Frage |
| Luma | Feld leuchtet wie üblich, Tipp erscheint erst mit dem Start des Countdowns |
| Tintenmine | Ganzer Balken läuft für alle in 10 s ab (2 s pro Stufe) |
| Itembox auf dem Feld | Geht an die Person, die richtig buzzert, sonst fliegt sie raus |
