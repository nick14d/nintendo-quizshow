# Architektur – Letztes Herz

## Überblick

```
Browser (Host-Panel)  ─┐                    ┌─ Browser (Teilnehmer, /play)
Browser (Streamview) ──┼── Socket.IO ──► Node-Server (Express + Socket.IO)
                       │                    │   autoritativer Spielstand im RAM
                       └──── WebRTC-Mesh (nur Video, direkt zwischen Browsern) ────┘
```

* **Ein Prozess**: Express liefert das gebaute React-Frontend aus und betreibt Socket.IO. Kein externer Dienst nötig, läuft auf jedem Node-Hoster (Render, Koyeb, eigener Server).
* **Server ist die einzige Wahrheit**: Herzen, Punkte, Felder, Reihenfolge und Countdown werden nur im Server verändert (`server/game.ts`). Clients senden Befehle, der Server prüft und verteilt den neuen Zustand an alle.
* **Kameras**: WebRTC-Mesh. Jeder Host/Teilnehmer schickt sein Kamerabild direkt an alle anderen Browser (max. 700 kbit/s, 24 fps, 640×480). Der Server vermittelt nur die Verbindungsdaten (Signalisierung). Kein Audio – gesprochen wird im Discord.
  * Für 2–8 Personen ist ein Mesh die einfachste und kostenlose Lösung. Ab ca. 8 Kameras wird der Upload pro Person spürbar (n−1 Streams). Dann wäre ein SFU (z. B. Cloudflare Realtime SFU, LiveKit) der nächste Schritt.
  * Ohne TURN-Server funktionieren Verbindungen in den meisten Heimnetzen. Für strikte NATs/Mobilfunk kann ein TURN-Server per Umgebungsvariable ergänzt werden (README).

## Rollen und Rechte

| Rolle | Zugang | Darf |
|---|---|---|
| Host | `hostToken` (32 Zeichen, nur im Browser des Erstellers gespeichert) | alle `host:cmd`-Befehle, bekommt `hostState` mit Lösungen |
| Teilnehmer | `playerToken` (bei Beitritt über gültigen Einladungscode vergeben) | eigenen Bereit-Status, eigene Kamera melden |
| Streamview | `streamKey` (im Link hinter `#`, wird nie an den Server-Log/Referrer übertragen) | nur lesen |

* Prüfung passiert **serverseitig** beim Socket-Handshake (`io.use`) und bei jedem Befehl (`socket.data.role === 'host'`).
* Öffentlicher Zustand (`PublicState`) enthält für **unbenutzte Felder nur die ID** – kein Name, kein Bild. Die Lösungslisten liegen nur auf dem Server und werden nicht ins Frontend-Bundle gebaut (`/api/categories` liefert nur Titel und Anzahl).
* Einladungscode: 8 Zeichen aus 32 Symbolen (~10¹² Möglichkeiten) plus Rate-Limits für Beitritt, Session-Erstellung und fehlgeschlagene Socket-Anmeldungen.
* Entfernte Teilnehmer: Token wird gesperrt. Der Host kann zusätzlich den Beitritt schließen.

## Spielmechanik (server/game.ts)

* Reihum nennt der Spieler am Zug einen Begriff. Host klickt das Feld (oder tippt und drückt Enter) → richtig. „Falsch“ kostet ein Herz.
* Bereits genannte Felder können nicht erneut als richtig gewertet werden; das Host-Panel bietet stattdessen „als falsch werten“.
* Bei 0 Herzen scheidet man aus und wird bei der Reihenfolge übersprungen.
* Ein Spiel endet, wenn alle ausgeschieden sind, alle Felder genannt wurden oder der Host es beendet (optional: sobald nur noch eine Person übrig ist).
* Rangfolge eines Spiels: verbleibende Herzen → später ausgeschieden → mehr richtige Antworten. Gleichstand = geteilter Sieg.
* Gesamtwertung: `Spielsiege × a + übrige Herzen (Summe aller Spiele) × b + Punkte × c` – a, b, c stellt der Host ein.
* Countdown: Server speichert die Endzeit; Clients rechnen mit synchronisierter Uhr (Ping-Messung), deshalb sehen alle dieselbe Zeit. Ablauf wird serverseitig per Timer erkannt.
* Rückgängig: Vor jeder Spielaktion wird ein Snapshot gespeichert (max. 100 pro Spiel), auch ein manuelles Spielende ist rückgängig zu machen.

## Grenzen

* Spielstände liegen im Arbeitsspeicher. Startet der Server neu (Deploy, Free-Tier-Schlafmodus), sind laufende Sessions weg. Während gespielt wird, hält ein Keepalive die Instanz wach.
* Eine Instanz – für Freundesrunden mehr als ausreichend; horizontales Skalieren bräuchte einen Redis-Adapter.
