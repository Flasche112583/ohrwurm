# Ohrwurm

Ein Song-Ratespiel mit Musik von SoundCloud. Du hörst nur einen winzigen Ausschnitt und tippst den Song ein. Jeder Fehlversuch oder Skip schaltet ein längeres Stück frei.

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
- `songs.json` – die Songliste: `[SoundCloud-Pfad, Künstler, Titel, Genre, Jahrzehnt, Jahr]`

Neue Songs hinzufügen: einfach eine Zeile in `songs.json` ergänzen. Der Pfad ist der Teil der SoundCloud-Adresse nach `soundcloud.com/`.

## Wie die Musik reinkommt
Das Spiel nutzt das offizielle [SoundCloud Widget](https://developers.soundcloud.com/docs/api/html5-widget): einen eingebetteten Player, den man per JavaScript steuert (`load`, `play`, `pause`, `seekTo`). Dafür braucht man keinen API-Schlüssel.

## Regeln (SoundCloud-Nutzungsbedingungen)
- Nicht kommerziell: keine Werbung, kein Geld verdienen.
- Künstler nennen und verlinken: Nach jeder Runde zeigt das Spiel den echten Player und den Link.
- Keine Songs herunterladen oder speichern, nur streamen.

## In Framer einbauen
In Framer ein **Embed**-Element einfügen, Typ „URL“, und die Spiel-Adresse oben eintragen.
