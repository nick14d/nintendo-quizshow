# Soundeffekte

Alle Sounds stammen aus **Kenney – Interface Sounds** (https://kenney.nl/assets/interface-sounds),
Lizenz **CC0 1.0** (gemeinfrei, keine Namensnennung nötig – wir nennen Kenney trotzdem gern).
Bezogen über die verlustfreie WAV-Ausgabe https://github.com/Calinou/kenney-interface-sounds,
auf Spitzenpegel normalisiert und als MP3 (96 kbit/s, mono) in `public/sounds/` abgelegt.

| Datei | Original | Wann |
|---|---|---|
| correct.mp3 | confirmation_002 | richtige Antwort |
| eliminated.mp3 | minimize_006 | Spieler scheidet aus |
| tick.mp3 | tick_001 | Countdown, letzte 3 Sekunden |
| roundStart.mp3 | maximize_006 | Rundenstart |
| roundEnd.mp3 | confirmation_004 | Rundenende / Endstand |

Der Falsch-Sound wird im Browser erzeugt (`synthWrong` in `src/lib/sound.ts`), keine Datei.
