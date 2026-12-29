# Chat PDF Export

Einen Paseo-Chat als PDF oder Markdown exportieren, mit Live-Vorschau. [English](README.md)

![Chat PDF Export](assets/screenshot-de.png)

[OVERVIEW.de.md](OVERVIEW.de.md) beschreibt Funktionen, Einstellungen und Datenfluss.

## Aus dem Quelltext installieren

Benötigt Node.js 20 oder neuer. Plugins müssen in den Paseo-Einstellungen aktiviert sein. Plugins sind vertrauenswürdiger Code ohne Sandbox, lies also zuerst den Quelltext.

```sh
npm ci --ignore-scripts
npm run check
paseo plugin install "$(pwd)"
```

Nach einer Änderung lädt `paseo plugin reload chat-pdf-export` das Plugin neu. Die Tests erzeugen echte PDF-Dateien und brauchen einen installierten Chromium-basierten Browser.

## Funktionsweise

1. `server/timeline.ts` lädt die Unterhaltung seitenweise vom Daemon.
2. `server/markdown-renderer.ts` und `server/html-renderer.ts` erzeugen das Markdown- oder HTML-Dokument. HTML in Nachrichten wird maskiert.
3. `server/pdf-generator.ts` startet einen Headless-Browser mit temporärem Profil, druckt das Dokument und entfernt das Profil.
4. `server/genui.ts` bündelt die Komponenten des installierten Plugins Generative UI, der Headless-Browser zeichnet damit dessen Blöcke. Gelingt das nicht, bleibt der Quelltext stehen.
5. Die Vorschau überträgt gerenderte Seiten als Bilder und funktioniert deshalb auch in den nativen Apps.

## Lizenz

MIT
