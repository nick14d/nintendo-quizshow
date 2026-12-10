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
- Klauen: Wer jetzt zuerst buzzert, antwortet für die halben Punkte (gerundet). Falsch kostet ebenfalls die Hälfte, danach dürfen die Übrigen weiter buzzern.
- Ist das Feld gespielt (richtig, aufgedeckt oder übersprungen), geht der Zug an die Person nach der, die gewählt hat. Eine zurückgelegte, noch unbewertete Frage behält den Zug.
- Der Host kann den Zug von Hand setzen („Am Zug“ im Punkte-Panel) und das Antwortrecht weiterhin manuell vergeben.

## Mehrere Boards und doppelte Punkte (seit 10.12.2026)

- Das Spiel endet nie von selbst. Vom Brett aus (und auch noch nach dem Endstand) kann der Host im Pult unter „Nächstes Board“ ein beliebiges vollständiges Board wählen und weiterspielen.
- Die Punkte bleiben stehen, das neue Brett beginnt frisch. Mit „Doppelte Punkte“ (Standard an) werden alle Punktwerte des neuen Boards verdoppelt, damit gelten auch Klauen und Abzug doppelt.
- Die Streamview zeigt „Runde N“ und „Doppelte Punkte“. Der Wechsel lässt sich rückgängig machen. „Neues Spiel“ startet wieder mit dem ersten Board.
