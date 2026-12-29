import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const ExportThemeSchema = z.enum(["light", "dark"]);
export type ExportTheme = z.infer<typeof ExportThemeSchema>;

export const PageFormatSchema = z.enum(["A4", "Letter"]);
export type PageFormat = z.infer<typeof PageFormatSchema>;

export const ToolCallModeSchema = z.enum(["none", "compact", "detailed"]);
export type ToolCallMode = z.infer<typeof ToolCallModeSchema>;

export const UiLanguageSchema = z.enum(["auto", "en", "de"]);
export type UiLanguage = z.infer<typeof UiLanguageSchema>;

export const ExportOptionsSchema = z.object({
  theme: ExportThemeSchema.default("light"),
  pageFormat: PageFormatSchema.default("A4"),
  includeTimestamps: z.boolean().default(true),
  includeDateDividers: z.boolean().default(true),
  includeHeader: z.boolean().default(true),
  includePageNumbers: z.boolean().default(false),
  includeToolCalls: ToolCallModeSchema.default("compact"),
  includeReasoning: z.boolean().default(false),
  includeTurnMetrics: z.boolean().default(true),
  includeSystemEvents: z.boolean().default(true),
  includeImages: z.boolean().default(true),
  renderMath: z.boolean().default(true),
  locale: z.string().default("auto"),
  customTitle: z.string().optional(),
});

export type ExportOptions = z.infer<typeof ExportOptionsSchema>;
export type ExportOptionsInput = z.input<typeof ExportOptionsSchema>;

export const PdfExportPreferencesSchema = z.object({
  theme: ExportThemeSchema.default("light"),
  pageFormat: PageFormatSchema.default("A4"),
  includeTimestamps: z.boolean().default(true),
  includeDateDividers: z.boolean().default(true),
  includeHeader: z.boolean().default(true),
  includePageNumbers: z.boolean().default(false),
  includeToolCalls: ToolCallModeSchema.default("compact"),
  includeReasoning: z.boolean().default(false),
  includeTurnMetrics: z.boolean().default(true),
  includeSystemEvents: z.boolean().default(true),
  includeImages: z.boolean().default(true),
  renderMath: z.boolean().default(true),
  uiLanguage: UiLanguageSchema.default("auto"),
  locale: z.string().default("auto"),
  outputDir: z.string().default(""),
  openAfterExport: z.boolean().default(true),
  showComposerPill: z.boolean().default(true),
  browserPath: z.string().default(""),
});

export type PdfExportPreferences = z.infer<typeof PdfExportPreferencesSchema>;

export const pdfExportSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: PdfExportPreferencesSchema,
});

export function preferencesToOptions(prefs: PdfExportPreferences): ExportOptions {
  return {
    theme: prefs.theme,
    pageFormat: prefs.pageFormat,
    includeTimestamps: prefs.includeTimestamps,
    includeDateDividers: prefs.includeDateDividers,
    includeHeader: prefs.includeHeader,
    includePageNumbers: prefs.includePageNumbers,
    includeToolCalls: prefs.includeToolCalls,
    includeReasoning: prefs.includeReasoning,
    includeTurnMetrics: prefs.includeTurnMetrics,
    includeSystemEvents: prefs.includeSystemEvents,
    includeImages: prefs.includeImages,
    renderMath: prefs.renderMath,
    locale: prefs.locale,
  };
}

export const OutputDestinationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("default") }),
  z.object({ mode: z.literal("workspace") }),
  z.object({ mode: z.literal("custom"), path: z.string().trim().min(1) }),
]);
export type OutputDestination = z.infer<typeof OutputDestinationSchema>;

export const PdfPreviewPageSchema = z.object({
  page: z.number().int().positive(),
  pageCount: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  image: z.string(),
});
export type PdfPreviewPage = z.infer<typeof PdfPreviewPageSchema>;

export const previewChatRpc = defineRpc({
  name: "chat-pdf.preview",
  input: z.object({
    agentId: z.string().min(1),
    workspaceId: z.string().optional(),
    options: ExportOptionsSchema.partial().optional(),
    clientLocale: z.string().optional(),
    renderMermaid: z.boolean().default(true),
  }),
  output: z.object({
    html: z.string(),
    previewId: z.string().nullable(),
    firstPage: PdfPreviewPageSchema.nullable(),
    workspaceOutputDir: z.string().nullable(),
    title: z.string(),
    suggestedFileName: z.string(),
    messageCount: z.number(),
    userMessageCount: z.number(),
    assistantMessageCount: z.number(),
    toolCallCount: z.number(),
    mermaidCount: z.number(),
    mermaidRenderedCount: z.number(),
    browserDetected: z.string().nullable(),
    defaultOutputDir: z.string(),
  }),
});

export const previewPageRpc = defineRpc({
  name: "chat-pdf.preview-page",
  input: z.object({ previewId: z.string(), page: z.number().int().positive() }),
  output: PdfPreviewPageSchema,
});

export const previewFileRpc = defineRpc({
  name: "chat-pdf.preview-file",
  input: z.object({ previewId: z.string() }),
  output: z.object({ filePath: z.string() }),
});

export const previewDownloadRpc = defineRpc({
  name: "chat-pdf.preview-download",
  input: z.object({ previewId: z.string().min(1) }),
  output: z.instanceof(Uint8Array),
});

export const exportPdfRpc = defineRpc({
  name: "chat-pdf.export",
  input: z.object({
    agentId: z.string().min(1),
    workspaceId: z.string().optional(),
    options: ExportOptionsSchema.partial().optional(),
    clientLocale: z.string().optional(),
    outputDir: z.string().optional(),
    destination: OutputDestinationSchema.optional(),
    previewId: z.string().optional(),
    fileName: z.string().optional(),
    openFile: z.boolean().optional(),
  }),
  output: z.object({
    filePath: z.string(),
    fileName: z.string(),
    sizeBytes: z.number(),
    messageCount: z.number(),
    userMessageCount: z.number(),
    assistantMessageCount: z.number(),
    toolCallCount: z.number(),
    mermaidCount: z.number(),
    durationMs: z.number(),
    opened: z.boolean(),
  }),
});

export const exportMarkdownRpc = defineRpc({
  name: "chat-pdf.export-markdown",
  input: z.object({
    agentId: z.string().min(1),
    workspaceId: z.string().optional(),
    options: ExportOptionsSchema.partial().optional(),
    clientLocale: z.string().optional(),
    outputDir: z.string().optional(),
    destination: OutputDestinationSchema.optional(),
    fileName: z.string().optional(),
    openFile: z.boolean().optional(),
  }),
  output: z.object({
    filePath: z.string(),
    fileName: z.string(),
    sizeBytes: z.number(),
    messageCount: z.number(),
    userMessageCount: z.number(),
    assistantMessageCount: z.number(),
    toolCallCount: z.number(),
    durationMs: z.number(),
    opened: z.boolean(),
  }),
});

export const downloadPdfRpc = defineRpc({
  name: "chat-pdf.download",
  input: z.object({
    filePath: z.string().min(1),
  }),
  output: z.instanceof(Uint8Array),
});

export const openExportedFileRpc = defineRpc({
  name: "chat-pdf.open-file",
  input: z.object({
    filePath: z.string().min(1),
    revealInFolder: z.boolean().default(false),
  }),
  output: z.object({
    ok: z.boolean(),
  }),
});

export const checkEnvironmentRpc = defineRpc({
  name: "chat-pdf.check-environment",
  input: z.object({
    browserPath: z.string().optional(),
  }),
  output: z.object({
    browserPath: z.string().nullable(),
    defaultOutputDir: z.string(),
    platform: z.string(),
  }),
});
