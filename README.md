# Ohrwurm

Ein Song-Ratespiel: Du hörst 1 Sekunde eines Songs und rätst aus 4 Titeln. Jeder Fehlversuch schaltet mehr frei (2, 4, 8, 16 Sekunden). Früh richtig = 5 Punkte, spät = 1 Punkt.

## Dateien
- `index.html` – eigenständige Version, im Browser öffnen oder über GitHub Pages hosten.
- `framer/Ohrwurm.tsx` – dieselbe Logik als Framer Code Component (mit Reglern für Playlist, Runden, Farben).

## Wie die Musik reinkommt
Das Spiel nutzt das offizielle [SoundCloud Widget](https://developers.soundcloud.com/docs/api/html5-widget): einen eingebetteten Player, den man per JavaScript steuert (`play`, `pause`, `seekTo`). Dafür braucht man keinen API-Schlüssel.

## Regeln (SoundCloud-Nutzungsbedingungen)
- Nicht kommerziell: keine Werbung, kein Geld verdienen.
- Künstler nennen und verlinken: Nach jeder Runde zeigt das Spiel den echten Player und den Link.
- Keine Songs herunterladen oder speichern, nur streamen.
