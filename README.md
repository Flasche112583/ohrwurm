# Ohrwurm

Ein Song-Ratespiel: Du hörst nur einen winzigen Ausschnitt und tippst den Song ein. Jeder Fehlversuch oder Skip schaltet ein längeres Stück frei.

**Spielen:** https://flasche112583.github.io/ohrwurm/

## Funktionen
- Genres: Hip-Hop, Deutschrap, Pop, R&B (oder alle)
- Jahrzehnte: Klassiker, 2000er, 2010er, 2020er
- 5 Schwierigkeiten (von 2 Sekunden bis 0,1 Sekunden Start-Ausschnitt)
- Suchfeld mit Vorschlägen über den ganzen Katalog
- Freund herausfordern: Link zum selben Song
- Serie, Rekord und Statistik (im Browser gespeichert)

## Dateien
- `index.html` – das ganze Spiel (HTML, CSS, JavaScript)
- `songs.json` – die Songliste: `[Apple-ID, Künstler, Titel, Genre, Jahrzehnt, Jahr, Hörproben-URL, Apple-Music-Link]`

## Wie die Musik reinkommt
Die Songs sind 30-Sekunden-Hörproben von Apple ([iTunes Search API](https://performance-partners.apple.com/search-api)).
Das Spiel lädt eine Hörprobe komplett, wandelt sie mit `decodeAudioData` in rohe Audiodaten um und spielt sie
über die **Web Audio API** ab. Start und Stopp sind dadurch auf 1/44100 Sekunde genau, auch am iPhone.
Während du rätst, wird der nächste Song schon im Hintergrund geladen.

## Regeln
- Nicht kommerziell: keine Werbung, kein Geld verdienen.
- Bei jedem Song steht „Hörprobe bereitgestellt von iTunes“ und ein Link zu Apple Music.
- Hörproben werden nur abgespielt, nicht gespeichert.

## In Framer einbauen
In Framer ein **Embed**-Element einfügen, Typ „URL“, und die Spiel-Adresse oben eintragen.
