Chat PDF Export saves the conversation with an agent as a PDF or Markdown file, with a live preview.

## Where to find it

- The **PDF** pill above the composer opens the most common options.
- **Export chat as PDF** in the Command Center, or Cmd+Shift+E or Ctrl+Shift+E, opens the panel with the preview.
- `/export-pdf` and `/export-md` export directly. `/export-pdf preview` opens the preview.

## What it does

- Loads the whole conversation, including older messages.
- Renders Markdown, tables, task lists, highlighted code, formulas, Mermaid diagrams and images. Text in the PDF can be searched.
- Draws the cards, charts and forms of the Generative UI plugin as in the chat when it is installed on the host. Collapsed details and all tabs are printed open. Files and project data show their state at export time. The Markdown export contains their source.
- Includes or hides timestamps, date dividers, header, tool calls, reasoning, turn metrics, system notices and page numbers.
- Offers a light and a dark style, A4 and Letter, and dates in English or German.
- Saves on the host in the default folder, in the workspace or in a folder of your choice. You can then open, reveal, download or copy the file path.

## Requirements and data

- Paseo 0.22.0 or newer.
- Google Chrome, Chromium, Microsoft Edge or Brave on the host for PDF and preview. Set the path in the plugin settings if the browser is not found. Markdown export needs no browser.
- The host creates the files locally. If a message embeds an image from a web address, the browser loads that image from its server. Turn off images to prevent this.
- The plugin has no telemetry and needs no account.
- Exported files contain the conversation in plain form, including paths and tool output that you choose to include.

## Settings

Settings hold the defaults for all options, the output folder, whether a file opens after the export, the browser path and the composer pill.

The interface is available in English and German. By default it follows the language of Paseo; the plugin settings can fix it to one language.
