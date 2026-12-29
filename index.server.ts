import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import type { PluginServerContext, PluginHandlerContext } from "@getpaseo/plugin/server";
import {
  checkEnvironmentRpc, downloadPdfRpc, exportMarkdownRpc, exportPdfRpc, ExportOptionsSchema, openExportedFileRpc,
  pdfExportSettings, PdfExportPreferencesSchema, preferencesToOptions, previewChatRpc, previewPageRpc, previewFileRpc, previewDownloadRpc,
  type ExportOptions, type PdfExportPreferences,
} from "./shared/contracts";
import { renderChatToHtml } from "./server/html-renderer";
import { createGenUiBridge } from "./server/genui";
import { renderChatToMarkdown } from "./server/markdown-renderer";
import {
  allocateUniqueFilePath, detectBrowserPath, generatePdfBuffer, GENUI_SCRIPT_FILE, getMermaidScriptFileUrl,
  openFileOnHost, renderPdfPage, resolveOutputDir, outputDirPath, selectOutputDir,
} from "./server/pdf-generator";
import { buildSuggestedFileName, loadFullChatTimeline, type ExportedChatData } from "./server/timeline";

type Rendered = ReturnType<typeof renderChatToHtml>;
type PreviewDocument = {
  agentId: string;
  workspaceId: string | null;
  workspaceOutputDir: string | null;
  title: string;
  suggestedFileName: string;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  toolCallCount: number;
  mermaidCount: number;
  mermaidRenderedCount: number;
  pdfBuffer: Buffer;
  browserPath?: string;
  expiresAt: number;
  tempDirectory?: string;
  tempFilePath?: string;
};

const PREVIEW_TTL = 30 * 60_000;
const MAX_PREVIEWS = 4;
const MAX_PREVIEW_BYTES = 192 * 1024 * 1024;

function metadata(rendered: Rendered) {
  return {
    title: rendered.title,
    suggestedFileName: buildSuggestedFileName(rendered.title),
    messageCount: rendered.messageCount,
    userMessageCount: rendered.userMessageCount,
    assistantMessageCount: rendered.assistantMessageCount,
    toolCallCount: rendered.toolCallCount,
    mermaidCount: rendered.mermaidDiagrams.length,
  };
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(pdfExportSettings);
  const exportedPdfAllowlist = new Set<string>();
  const previews = new Map<string, PreviewDocument>();

  function isAllowedExportPath(candidate: string): boolean {
    const normalized = resolve(candidate);
    const lower = normalized.toLowerCase();
    return exportedPdfAllowlist.has(normalized) && (lower.endsWith(".pdf") || lower.endsWith(".md"));
  }

  function removePreview(id: string) {
    const doc = previews.get(id);
    if (doc?.tempDirectory) rmSync(doc.tempDirectory, { recursive: true, force: true });
    previews.delete(id);
  }

  function prunePreviews() {
    for (const [id, doc] of previews) {
      if (doc.expiresAt <= Date.now()) removePreview(id);
    }
    while (previews.size > MAX_PREVIEWS ||
      [...previews.values()].reduce((bytes, doc) => bytes + doc.pdfBuffer.byteLength, 0) > MAX_PREVIEW_BYTES) {
      const oldest = previews.keys().next().value;
      if (!oldest) break;
      removePreview(oldest);
    }
  }

  const expiryTimer = setInterval(prunePreviews, 60_000);
  expiryTimer.unref();

  function storePreview(doc: PreviewDocument): string {
    if (doc.pdfBuffer.byteLength > MAX_PREVIEW_BYTES) throw new Error("The generated PDF is too large for the preview cache.");
    const id = randomUUID();
    previews.set(id, doc);
    prunePreviews();
    return id;
  }

  function getPreview(id: string): PreviewDocument {
    prunePreviews();
    const doc = previews.get(id);
    if (!doc) throw new Error("The PDF preview has expired. Refresh the preview before exporting.");
    doc.expiresAt = Date.now() + PREVIEW_TTL;
    previews.delete(id);
    previews.set(id, doc);
    return doc;
  }

  async function readPrefs(): Promise<PdfExportPreferences> {
    const state = await settings.read();
    return state.status === "ready" ? state.values : PdfExportPreferencesSchema.parse({});
  }

  function mergeOptions(prefs: PdfExportPreferences, overrides?: Partial<ExportOptions>, clientLocale?: string): ExportOptions {
    const merged = ExportOptionsSchema.parse({ ...preferencesToOptions(prefs), ...overrides });
    return merged.locale === "auto" ? { ...merged, locale: clientLocale?.trim() || "en-US" } : merged;
  }

  async function prepareDocument(paseo: PluginHandlerContext["paseo"], chat: ExportedChatData, prefs: PdfExportPreferences, options: ExportOptions): Promise<PreviewDocument> {
    const genui = await createGenUiBridge(paseo, chat.meta.agentId);
    const rendered = renderChatToHtml(chat, options, {
      forPreview: false, mermaidScriptUrl: getMermaidScriptFileUrl(),
      genui: genui && { scriptUrl: GENUI_SCRIPT_FILE, token: genui.token },
    });
    const result = await generatePdfBuffer({
      html: rendered.html, title: rendered.title, pageFormat: options.pageFormat, theme: options.theme,
      locale: options.locale, exportedAt: chat.meta.exportedAt, browserPath: prefs.browserPath,
      includePageNumbers: options.includePageNumbers,
      genui: rendered.genuiBlocks.length > 0 ? genui : null,
    });
    return {
      ...metadata(rendered),
      agentId: chat.meta.agentId,
      workspaceId: chat.meta.workspaceId,
      workspaceOutputDir: chat.meta.workspaceDirectory ?? null,
      mermaidRenderedCount: result.mermaidRendered,
      pdfBuffer: result.pdfBuffer,
      browserPath: prefs.browserPath,
      expiresAt: Date.now() + PREVIEW_TTL,
    };
  }

  async function loadChat(input: { agentId: string; workspaceId?: string }, context: PluginHandlerContext) {
    return loadFullChatTimeline(context.paseo, input.agentId, input.workspaceId);
  }

  server.handle(checkEnvironmentRpc, async ({ browserPath }) => {
    const prefs = await readPrefs();
    return {
      browserPath: detectBrowserPath(browserPath ?? prefs.browserPath),
      defaultOutputDir: outputDirPath(prefs.outputDir),
      platform: process.platform,
    };
  });

  server.handle(previewChatRpc, async (input, context) => {
    const prefs = await readPrefs();
    const options = mergeOptions(prefs, input.options, input.clientLocale);
    const chat = await loadChat(input, context);
    const browserDetected = detectBrowserPath(prefs.browserPath);
    const defaultOutputDir = outputDirPath(prefs.outputDir);
    const workspaceOutputDir = chat.meta.workspaceDirectory ?? null;
    if (!browserDetected) {
      const rendered = renderChatToHtml(chat, options, { forPreview: true });
      return { ...metadata(rendered), html: rendered.html, previewId: null, firstPage: null,
        mermaidRenderedCount: 0, browserDetected, defaultOutputDir, workspaceOutputDir };
    }

    const doc = await prepareDocument(context.paseo, chat, prefs, options);
    const firstPage = await renderPdfPage(doc.pdfBuffer, 1, doc.browserPath);
    const previewId = storePreview(doc);
    return {
      title: doc.title, suggestedFileName: doc.suggestedFileName, messageCount: doc.messageCount,
      userMessageCount: doc.userMessageCount, assistantMessageCount: doc.assistantMessageCount,
      toolCallCount: doc.toolCallCount, mermaidCount: doc.mermaidCount, mermaidRenderedCount: doc.mermaidRenderedCount,
      html: "", previewId, firstPage, browserDetected, defaultOutputDir, workspaceOutputDir,
    };
  });

  server.handle(previewPageRpc, async ({ previewId, page }) => {
    const doc = getPreview(previewId);
    return renderPdfPage(doc.pdfBuffer, page, doc.browserPath);
  });

  server.handle(previewFileRpc, ({ previewId }) => {
    const doc = getPreview(previewId);
    if (doc.tempFilePath && existsSync(doc.tempFilePath)) return { filePath: doc.tempFilePath };
    const directory = doc.tempDirectory ?? mkdtempSync(join(tmpdir(), "paseo-chat-pdf-preview-"));
    doc.tempDirectory = directory;
    const filePath = join(directory, doc.suggestedFileName);
    writeFileSync(filePath, doc.pdfBuffer, { flag: "wx", mode: 0o600 });
    doc.tempFilePath = filePath;
    return { filePath };
  });

  server.handle(previewDownloadRpc, ({ previewId }) => {
    const doc = getPreview(previewId);
    return new Uint8Array(doc.pdfBuffer.buffer, doc.pdfBuffer.byteOffset, doc.pdfBuffer.byteLength);
  });

  server.handle(exportPdfRpc, async (input, context) => {
    const startedAt = Date.now();
    const prefs = await readPrefs();
    const options = mergeOptions(prefs, input.options, input.clientLocale);
    const doc = input.previewId
      ? getPreview(input.previewId)
      : await prepareDocument(context.paseo, await loadChat(input, context), prefs, options);
    if (doc.agentId !== input.agentId || (input.workspaceId && doc.workspaceId !== input.workspaceId)) {
      throw new Error("The preview belongs to a different chat.");
    }

    const targetDir = input.destination
      ? selectOutputDir(prefs.outputDir, doc.workspaceOutputDir, input.destination)
      : outputDirPath(input.outputDir ?? prefs.outputDir);
    const outputDir = resolveOutputDir(targetDir);
    const filePath = allocateUniqueFilePath(outputDir, input.fileName?.trim() || doc.suggestedFileName);
    writeFileSync(filePath, doc.pdfBuffer, { flag: "wx" });
    exportedPdfAllowlist.add(resolve(filePath));
    const opened = (input.openFile ?? prefs.openAfterExport) ? await openFileOnHost(filePath, false) : false;

    return {
      filePath, fileName: basename(filePath), sizeBytes: doc.pdfBuffer.byteLength,
      messageCount: doc.messageCount, userMessageCount: doc.userMessageCount,
      assistantMessageCount: doc.assistantMessageCount, toolCallCount: doc.toolCallCount,
      mermaidCount: doc.mermaidCount, durationMs: Date.now() - startedAt, opened,
    };
  });

  server.handle(exportMarkdownRpc, async (input, context) => {
    const startedAt = Date.now();
    const prefs = await readPrefs();
    const options = mergeOptions(prefs, input.options, input.clientLocale);
    const chat = await loadChat(input, context);
    const rendered = renderChatToMarkdown(chat, options);
    const workspaceOutputDir = chat.meta.workspaceDirectory ?? null;

    const targetDir = input.destination
      ? selectOutputDir(prefs.outputDir, workspaceOutputDir, input.destination)
      : outputDirPath(input.outputDir ?? prefs.outputDir);
    const outputDir = resolveOutputDir(targetDir);
    const suggested = buildSuggestedFileName(rendered.title, new Date(), ".md");
    const filePath = allocateUniqueFilePath(outputDir, input.fileName?.trim() || suggested, ".md");
    const markdownBuffer = Buffer.from(rendered.markdown, "utf8");
    writeFileSync(filePath, markdownBuffer, { flag: "wx" });
    exportedPdfAllowlist.add(resolve(filePath));
    const opened = (input.openFile ?? prefs.openAfterExport) ? await openFileOnHost(filePath, false) : false;

    return {
      filePath,
      fileName: basename(filePath),
      sizeBytes: markdownBuffer.byteLength,
      messageCount: rendered.messageCount,
      userMessageCount: rendered.userMessageCount,
      assistantMessageCount: rendered.assistantMessageCount,
      toolCallCount: rendered.toolCallCount,
      durationMs: Date.now() - startedAt,
      opened,
    };
  });

  server.handle(downloadPdfRpc, async ({ filePath }) => {
    if (!isAllowedExportPath(filePath) || !existsSync(filePath)) throw new Error("The requested export file is not available.");
    const buf = readFileSync(filePath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });

  server.handle(openExportedFileRpc, async ({ filePath, revealInFolder }) => {
    if (!isAllowedExportPath(filePath) || !existsSync(filePath)) throw new Error("The requested export file was not found.");
    return { ok: await openFileOnHost(filePath, revealInFolder) };
  });

  return () => { clearInterval(expiryTimer); exportedPdfAllowlist.clear(); for (const id of previews.keys()) removePreview(id); };
}
