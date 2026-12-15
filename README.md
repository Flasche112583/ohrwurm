# Ohrwurm

Ein Song-Ratespiel: Du hörst nur einen winzigen Ausschnitt (0,1 Sekunden) und tippst den Song ein. Jeder Fehlversuch oder Skip schaltet ein längeres Stück frei (0,3 s, 1 s, 4 s, 12 s).

**Spielen:** https://ohrwurm-spiel.pages.dev

## Funktionen
- Genres: Hip-Hop (Klassiker und 2000er), Rap (US ab 2010), Deutschrap, Rock, Pop (oder alle)
- Zwei Spielmodi, vorher auf dem Startbildschirm wählen:
  - **Runden:** 10 Songs, Punkte je nach Versuch (100, 80, 60, 40, 20)
  - **3 Leben:** so lange spielen, bis du 3 Songs nicht erkennst
- 5 Schwierigkeiten: bestimmen, wie bekannt die Songs sind (Leicht = nur die größten Hits, Unmöglich = Songs für echte Fans).
  Die Bekanntheit kommt aus zwei Quellen: Startwert aus echten Streaming-Zahlen (Deezer-Rang, pro Song als letzte Spalte in `songs.json`, 0 = Mega-Hit, 1 = unbekannt)
  und aus den Spielen selbst: Das Spiel zählt anonym, wie schnell ein Song erkannt wurde (`functions/api/stats.js`, Datenbank Cloudflare D1, Tabelle `plays`).
  Je mehr Spiele ein Song hat, desto mehr zählt die Messung. Ist die Datenbank nicht erreichbar, gilt einfach der Startwert.
- Eigene Spotify-Playlist: Link einer öffentlichen Playlist einfügen, dann erscheint das Genre „Playlist“. `functions/api/playlist.js` liest Titel und Künstler von der Spotify-Einbett-Seite (kein Login, höchstens 100 Songs). Die Hörprobe wird erst beim Spielen bei iTunes gesucht, nicht gefundene Songs werden übersprungen. Schwierigkeit und Rekorde gelten dort nicht. Alternativ eine CSV-Datei hochladen (Knopf „CSV“, z. B. von Exportify, Spalten „Track Name“ und „Artist Name(s)“): keine Grenze bei der Songzahl. Die offizielle Spotify-API geht nicht, sie liefert seit Februar 2026 im Entwicklungsmodus nur eigene Playlists.
- Suchfeld mit Vorschlägen über den ganzen Katalog
- Rekorde pro Modus und Schwierigkeit, Statistik (im Browser gespeichert)

## Dateien
- `index.html` – das ganze Spiel (HTML, CSS, JavaScript)
- `songs.json` – die Songliste: `[Apple-ID, Künstler, Titel, Genre, Hörproben-URL, Apple-Music-Link, Startwert Bekanntheit]` (Genre: hiphop, rap, deutschrap, rock, pop). Gebaut von `scripts/build-songs.mjs` (GitHub-Workflow „Songliste bauen“): sortiert nach Spotify-Gesamt-Streams in Deutschland (kworb.net), nur normale Songs (keine Remixe, Weihnachts- oder Kinderlieder)
- `functions/api/playlist.js` – liest eine öffentliche Spotify-Playlist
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
