Chat PDF Export speichert die Unterhaltung mit einem Agent als PDF- oder Markdown-Datei, mit Live-Vorschau.

## Wo du es findest

- Die Pill **PDF** über dem Eingabefeld öffnet die häufigsten Optionen.
- **Chat als PDF exportieren** im Command Center oder Cmd+Shift+E bzw. Strg+Umschalt+E öffnet das Panel mit der Vorschau.
- `/export-pdf` und `/export-md` exportieren direkt. `/export-pdf vorschau` öffnet die Vorschau.

## Funktionen

- Lädt die ganze Unterhaltung, auch ältere Nachrichten.
- Stellt Markdown, Tabellen, Aufgabenlisten, hervorgehobenen Code, Formeln, Mermaid-Diagramme und Bilder dar. Der Text im PDF ist durchsuchbar.
- Zeichnet die Karten, Diagramme und Formulare des Plugins Generative UI wie im Chat, wenn es auf dem Host installiert ist. Zugeklappte Details und alle Tabs sind im PDF aufgeklappt. Dateien und Projektdaten zeigen den Stand beim Export. Der Markdown-Export enthält ihren Quelltext.
- Zeigt oder verbirgt Uhrzeiten, Datumstrenner, Kopfzeile, Tool-Aufrufe, Gedankengang, Turn-Metriken, System-Hinweise und Seitenzahlen.
- Bietet einen hellen und einen dunklen Stil, A4 und Letter sowie Datumsangaben auf Deutsch oder Englisch.
- Speichert auf dem Host im Standardordner, im Workspace oder in einem eigenen Ordner. Danach kannst du die Datei öffnen, im Ordner zeigen, herunterladen oder ihren Pfad kopieren.

## Voraussetzungen und Daten

- Paseo ab 0.22.0.
- Google Chrome, Chromium, Microsoft Edge oder Brave auf dem Host für PDF und Vorschau. Wird der Browser nicht gefunden, trage den Pfad in den Plugin-Einstellungen ein. Der Markdown-Export braucht keinen Browser.
- Der Host erzeugt die Dateien lokal. Bindet eine Nachricht ein Bild von einer Webadresse ein, lädt der Browser es von dort. Schalte Bilder aus, um das zu verhindern.
- Das Plugin hat keine Telemetrie und braucht kein Konto.
- Exportierte Dateien enthalten die Unterhaltung im Klartext, auch Pfade und Tool-Ausgaben, die du einschließt.

## Einstellungen

Die Einstellungen enthalten die Vorgaben für alle Optionen, den Ausgabeordner, das Öffnen nach dem Export, den Browser-Pfad und die Pill.

Die Oberfläche gibt es auf Deutsch und Englisch. Standardmäßig folgt sie der Sprache von Paseo; in den Plugin-Einstellungen lässt sie sich fest einstellen.
