# Ohrwurm

Ein Song-Ratespiel: Du hörst nur einen winzigen Ausschnitt (0,1 Sekunden) und tippst den Song ein. Pro Song hast du 3 Rateversuche. „Mehr hören“ schaltet Stufe für Stufe ein längeres Stück frei (0,3 s, 1 s, 4 s, 12 s) und kostet keinen Versuch, aber der Song ist dann weniger wert.

**Spielen:** https://ohrwurm-spiel.pages.dev

## Funktionen
- Genres: Hip-Hop (Klassiker und 2000er), Rap (US ab 2010), Deutschrap, Rock, Pop (oder alle)
- Allein, zwei Modi auf dem Startbildschirm:
  - **Classic:** 10 Songs. Punkte nach Hörzeit (100, 80, 60, 40, 20), dazu +20 beim 1. und +10 beim 2. Versuch
  - **Songmarathon:** 3 Leben, höchstens 5. +1 Leben bei 0,1 oder 0,3 s im 1. Versuch, −1 bei 12 s oder nicht erkannt. Ergebnis ist, wie viele Songs du erkannt hast
- Lobby (2 bis 8 Spieler, alle raten dieselben Songs, geraten wird wie in Classic):
  - **Classic:** die meisten Punkte nach 5, 10 oder 20 Songs
  - **Lebenspunkte:** jeder verliert, was ihm zum Besten des Songs fehlt, ab Song 5 mal 1,5, mal 2, …
  - **Team** (ab 4): zwei Teams mit gemeinsamen Leben, je Team zählt nur das beste Ergebnis
  - **Ausscheiden** (ab 3): wer beim Song die wenigsten Punkte hat, fliegt raus, bei Gleichstand niemand
  - **Songmarathon:** jeder hat eigene Leben wie allein
  - Lebenspunkte, Team und Ausscheiden enden spätestens nach 20 Songs
- 5 Schwierigkeiten: bestimmen, wie bekannt die Songs sind (Leicht = nur die größten Hits, Unmöglich = Songs für echte Fans).
  Die Bekanntheit kommt aus zwei Quellen: Startwert aus echten Streaming-Zahlen (Deezer-Rang, pro Song als letzte Spalte in `songs.json`, 0 = Mega-Hit, 1 = unbekannt)
  und aus den Spielen selbst: Das Spiel zählt anonym, wie schnell ein Song erkannt wurde (`functions/api/stats.js`, Datenbank Cloudflare D1, Tabelle `plays`).
  Je mehr Spiele ein Song hat, desto mehr zählt die Messung. Ist die Datenbank nicht erreichbar, gilt einfach der Startwert.
- Eigene Playlists: Auf dem Startbildschirm unter „Eigene Playlists“ eine oder mehrere CSV-Dateien (oder die ZIP von „Export All“) von [Exportify](https://exportify.net) hochladen (Spalten „Track Name“ und „Artist Name(s)“). Jede Datei wird eine Playlist, gleiche Playlists werden nicht doppelt angelegt, „Alle Playlists“ mischt sie ohne doppelte Songs. Die Hörprobe wird erst beim Spielen bei iTunes gesucht, nicht gefundene Songs werden übersprungen. Schwierigkeit und Rekorde gelten dort nicht. Die Spotify-API selbst geht nicht: Seit Februar 2026 liefert sie im Entwicklungsmodus nur eigene Playlists.
- Suchfeld mit Vorschlägen über den ganzen Katalog
- Rekorde pro Modus und Schwierigkeit, Statistik (im Browser gespeichert)

## Dateien
- `index.html` – das ganze Spiel (HTML, CSS, JavaScript)
- `songs.json` – die Songliste: `[Apple-ID, Künstler, Titel, Genre, Hörproben-URL, Apple-Music-Link, Startwert Bekanntheit]` (Genre: hiphop, rap, deutschrap, rock, pop). Gebaut von `scripts/build-songs.mjs` (GitHub-Workflow „Songliste bauen“): sortiert nach Spotify-Gesamt-Streams in Deutschland (kworb.net), nur normale Songs (keine Remixe, Weihnachts- oder Kinderlieder)
- `lobby.js` und `worker/` – die Lobby im Browser und ihr Server (Cloudflare Worker mit Durable Object, Regeln in `worker/src/game.js`, Tests mit `node --test worker/test/*.test.mjs`)
- `functions/api/stats.js` – speichert und liefert die gemessenen Erkennungsraten (D1)
- `wrangler.toml` – verbindet die Datenbank `ohrwurm-spiel` mit dem Spiel

## Wie die Musik reinkommt
Die Songs sind 30-Sekunden-Hörproben von Apple ([iTunes Search API](https://performance-partners.apple.com/search-api)).
Das Spiel lädt eine Hörprobe komplett und wandelt sie mit `decodeAudioData` in rohe Audiodaten um.
Am Computer spielt die **Web Audio API** den Ausschnitt ab, Start und Stopp sind auf 1/44100 Sekunde genau.
Am iPhone schneidet das Spiel den Ausschnitt als kleine WAV-Datei zu und spielt sie mit einem `<audio>`-Element ab,
weil Web Audio dort manchmal stumm bleibt. Die Länge stimmt trotzdem genau, weil die Datei genau so lang ist.
Während du rätst, wird der nächste Song schon im Hintergrund geladen.

## Regeln
- Nicht kommerziell: keine Werbung, kein Geld verdienen.
- Bei jedem Song steht „Hörprobe bereitgestellt von iTunes“ und ein Link zu Apple Music.
- Hörproben werden nur abgespielt, nicht gespeichert.

## In Framer einbauen
In Framer ein **Embed**-Element einfügen, Typ „URL“, und die Spiel-Adresse oben eintragen.
