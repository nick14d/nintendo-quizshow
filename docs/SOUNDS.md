# Soundeffekte

Ausgewählt von Nick aus einer Ocarina-of-Time-Soundsammlung („OOT SFX WIP 2 – The Legend of Zelda: Ocarina of Time OST | Remastered“).
Die Datei wurde an den Pausen in 13 Einzelsounds zerlegt (Nummerierung in Reihenfolge), leise eingepegelt (Spitze −12 dBFS, Tick −17 dBFS)
und als MP3 (96 kbit/s, mono) in `public/sounds/` abgelegt.

| Datei | Sound-Nr. | Wann |
|---|---|---|
| correct.mp3 | 11 | richtige Antwort |
| wrong.mp3 | 10 | falsche Antwort / Zeit abgelaufen |
| eliminated.mp3 | 7 | Spieler scheidet aus |
| tick.mp3 | 9 | Countdown, letzte 3 Sekunden; Countdown-Feld (Jeopardy): Punkte sinken oder neuer Hinweis |
| buzzer.mp3 | Hupe | Jeopardy: jemand hat gebuzzert, auch beim Klauen, damit alle merken, dass der Buzzer besetzt ist. Kurzer Bläserstoß (0,3 s) aus echten Aufnahmen (FluidR3 GM, MIT-Lizenz), etwas lauter als die übrigen. Nick 24.12.: nicht elektronisch, kurz, nicht zu laut |
| roundStart.mp3 | 6 | Rundenstart |
| roundEnd.mp3 | 8 | Rundenende |
| final.mp3 | 12 | Endstand |

Hinweis: Die Sounds stammen aus einem Nintendo-Spiel (Fan-Remaster) und sind nicht frei lizenziert. Für ein privates, nicht kommerzielles Fanprojekt auf Nicks Wunsch eingebunden.

## Nintendo-Radio (seit 10.12.2026)

Hintergrundmusik für Teilnehmer im V-Menü (`src/lib/radio.ts`, Dateien in `public/radio/`). Songs hat Nick ausgewählt und hochgeladen.
Startet bei jedem Laden mit Luigi's Casino, danach zufällig (jede Runde neu gemischt). Plattenmitte hat pro Song eine eigene Farbe (`color` in `RADIO_TRACKS`). Pause wird gespeichert (`lh:radioPaused`). Lautstärke folgt dem Regler, Stumm schaltet auch das Radio stumm.
Neue Songs: mit `ffmpeg -i in.mp3 -map 0:a:0 -map_metadata -1 -af loudnorm=I=-20:TP=-2:LRA=11 -ar 44100 -ac 2 -b:a 128k public/radio/<name>.mp3` angleichen und in `RADIO_TRACKS` eintragen.

## Jeopardy-Items (seit 16.12.2026)

Von Nick ausgewählt, mit `ffmpeg -af "silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-18:TP=-3:LRA=11" -ac 1 -b:a 96k` angeglichen, in `public/sounds/item-<name>.mp3`:
bowser (Bowser-Lache beim Bowser-Feld), oneup (1-UP), cherry (Doppelkirsche), chomp (Kettenhund, bei jedem Schritt), lens (Auge der Wahrheit, wenn die Frage gezeigt wird), boo (Boo-Hoo), luma (Luma), ink (Tintenmine, wenn das Feld geöffnet wird). Blitz und Superstern haben keinen Sound. get (Zelda BotW "Item erhalten", auf 2,1 s gekürzt) spielt, sobald jemand ein Item bekommt (Nick 16.12.).
Bilder der Items liegen in `public/items/` (WebP).
