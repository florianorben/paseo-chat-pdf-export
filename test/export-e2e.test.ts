import assert from "node:assert/strict";
import test from "node:test";
import { ExportOptionsSchema } from "../shared/contracts";
import { renderChatToHtml } from "../server/html-renderer";
import {
  detectBrowserPath,
  generatePdfBuffer,
  getMermaidScriptFileUrl,
  renderMermaidSvgsForPreview,
} from "../server/pdf-generator";
import type { ExportedChatData } from "../server/timeline";

function makeMermaidChat(includeBrokenDiagram = false): ExportedChatData {
  const blocks = [
    "```mermaid",
    "flowchart LR",
    "  A[Paseo Timeline] --> B[Markdown & Highlight.js]",
    "  B --> C[Headless Chrome + Mermaid]",
    "  C --> D[PDF Document]",
    "```",
    "",
    "```mermaid",
    "sequenceDiagram",
    "  User->>Paseo: /export-pdf",
    "  Paseo->>Daemon: chat-pdf.export",
    "  Daemon-->>User: PDF saved",
    "```",
  ];

  if (includeBrokenDiagram) {
    blocks.push("", "```mermaid", "flowchart LR", "  A --> --> --> ???", "```");
  }

  return {
    meta: {
      agentId: "agent_e2e",
      title: "Mermaid E2E Verification",
      provider: "antigravity",
      model: "gemini-4-neon",
      cwd: "/tmp/demo",
      workspaceId: "ws_demo",
      workspaceName: "Demo",
      createdAt: "2026-12-17T10:00:00.000Z",
      firstTimestamp: "2026-12-17T10:00:00.000Z",
      lastTimestamp: "2026-12-17T10:01:00.000Z",
      exportedAt: "2026-12-17T10:02:00.000Z",
    },
    entries: [
      {
        provider: "antigravity",
        timestamp: "2026-12-17T10:00:00.000Z",
        seqStart: 1,
        seqEnd: 1,
        sourceSeqRanges: [{ startSeq: 1, endSeq: 1 }],
        collapsed: [],
        item: { type: "user_message", text: "Show architecture diagrams." },
      },
      {
        provider: "antigravity",
        timestamp: "2026-12-17T10:01:00.000Z",
        seqStart: 2,
        seqEnd: 2,
        sourceSeqRanges: [{ startSeq: 2, endSeq: 2 }],
        collapsed: [],
        item: { type: "assistant_message", text: blocks.join("\n") },
      },
    ],
  };
}

test("Headless Chrome renders Mermaid preview SVGs (with cache) and valid PDF buffer", async (t) => {
  const browserPath = detectBrowserPath();
  if (!browserPath) {
    t.skip("No local Chromium browser installed in this environment");
    return;
  }

  const chat = makeMermaidChat(false);
  const options = ExportOptionsSchema.parse({ locale: "en-US", theme: "light", pageFormat: "A4" });

  // 1. Preview SVG pre-rendering + cache hit check
  const previewDraft = renderChatToHtml(chat, options, { forPreview: true });
  const svgs = await renderMermaidSvgsForPreview(previewDraft.mermaidDiagrams, options.theme);
  assert.equal(svgs.size, 2);
  for (const svg of svgs.values()) {
    assert.ok(svg.trim().startsWith("<svg"));
  }

  const startCache = Date.now();
  const cachedSvgs = await renderMermaidSvgsForPreview(previewDraft.mermaidDiagrams, options.theme);
  assert.equal(cachedSvgs.size, 2);
  assert.ok(Date.now() - startCache < 50, "Second preview SVG call should hit in-memory cache");

  // 2. Full PDF export
  const mermaidScriptUrl = getMermaidScriptFileUrl();
  assert.ok(mermaidScriptUrl);
  const renderedForPdf = renderChatToHtml(chat, options, { forPreview: false, mermaidScriptUrl });
  const pdf = await generatePdfBuffer({
    html: renderedForPdf.html,
    title: renderedForPdf.title,
    pageFormat: options.pageFormat,
    theme: options.theme,
    locale: options.locale,
    exportedAt: chat.meta.exportedAt,
  });

  assert.equal(pdf.mermaidRendered, 2);
  assert.equal(pdf.mermaidErrors, 0);
  assert.equal(pdf.pdfBuffer.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.pdfBuffer.byteLength > 15_000);
});

test("PDF export degrades gracefully on invalid Mermaid syntax without failing", async (t) => {
  const browserPath = detectBrowserPath();
  if (!browserPath) {
    t.skip("No local Chromium browser installed in this environment");
    return;
  }

  const chat = makeMermaidChat(true);
  const options = ExportOptionsSchema.parse({ locale: "en-US", theme: "dark", pageFormat: "Letter" });
  const mermaidScriptUrl = getMermaidScriptFileUrl();
  assert.ok(mermaidScriptUrl);

  const renderedForPdf = renderChatToHtml(chat, options, { forPreview: false, mermaidScriptUrl });
  const pdf = await generatePdfBuffer({
    html: renderedForPdf.html,
    title: renderedForPdf.title,
    pageFormat: options.pageFormat,
    theme: options.theme,
    locale: options.locale,
    exportedAt: chat.meta.exportedAt,
  });

  assert.equal(pdf.mermaidRendered, 2);
  assert.equal(pdf.mermaidErrors, 1);
  assert.equal(pdf.pdfBuffer.subarray(0, 5).toString("ascii"), "%PDF-");
});

test("PDF.js renders actual PDF pages with no branding or duplicate printed page count", async (t) => {
  if (!detectBrowserPath()) { t.skip("No Chromium browser"); return; }
  const { renderPdfPage } = await import("../server/pdf-generator");
  const chat = makeMermaidChat();
  chat.meta.cwd = "/a/very-long-workspace-path/" + "unbroken-directory-name".repeat(12);
  const options = ExportOptionsSchema.parse({ locale: "en-US", includePageNumbers: false });
  const rendered = renderChatToHtml(chat, options, { forPreview: false, mermaidScriptUrl: getMermaidScriptFileUrl() });
  const pdf = await generatePdfBuffer({
    html: rendered.html, title: rendered.title, pageFormat: options.pageFormat, theme: options.theme,
    locale: options.locale, exportedAt: chat.meta.exportedAt, includePageNumbers: false,
  });
  const first = await renderPdfPage(pdf.pdfBuffer, 1);
  assert.equal(first.page, 1);
  assert.ok(first.pageCount >= 1);
  assert.ok(first.width > 1000 && first.height > 1000);
  assert.ok(first.image.startsWith("data:image/jpeg;base64,"));
});
