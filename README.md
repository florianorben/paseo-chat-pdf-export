# Chat PDF Export

Export a Paseo chat as PDF or Markdown, with live preview. [Deutsch](README.de.md)

![Chat PDF Export](assets/screenshot-en.png)

[OVERVIEW.md](OVERVIEW.md) describes the features, settings and data flow.

## Install from source

Requires Node.js 20 or newer. Plugins must be enabled in the Paseo settings. Plugins are trusted code without a sandbox, so read the source first.

```sh
npm ci --ignore-scripts
npm run check
paseo plugin install "$(pwd)"
```

After an edit, run `paseo plugin reload chat-pdf-export`. The tests render real PDF files and need an installed Chromium-based browser.

## How it works

1. `server/timeline.ts` loads the conversation page by page from the daemon.
2. `server/markdown-renderer.ts` and `server/html-renderer.ts` create the Markdown or HTML document. Raw HTML in messages is escaped.
3. `server/pdf-generator.ts` starts a headless browser with a temporary profile, prints the document and removes the profile.
4. `server/genui.ts` bundles the components of the installed Generative UI plugin, and the headless browser draws its blocks with them. If that fails, the source stays.
5. The preview sends rendered pages as images, so it also works in the native apps.

## License

MIT
