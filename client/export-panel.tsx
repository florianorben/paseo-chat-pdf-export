import { useAgent, useRpc, useSettings, useWorkspaceLayout, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { HtmlFrame, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { z } from "zod";
import {
  exportMarkdownRpc, exportPdfRpc, OutputDestinationSchema, pdfExportSettings, PdfExportPreferencesSchema, preferencesToOptions,
  previewChatRpc, previewDownloadRpc, previewFileRpc, type ExportOptions, type OutputDestination,
} from "../shared/contracts";
import { usePluginMessages } from "./messages";
import { ContentOptions, LayoutOptions } from "./options";
import { PdfPreview } from "./pdf-preview";
import { ExportResultBar, type ExportResult } from "./result";
import { Button, ChoiceRow, Empty, Field, IconButton, Notice, PanelRoot, Spinner, Toolbar, useUi } from "./ui";
import { canDownloadInBrowser, downloadPdfInBrowser } from "./web";

export const pdfPanelParamsSchema = z.object({
  autoExport: z.number().optional(),
  autoExportFormat: z.enum(["pdf", "markdown"]).optional(),
});
type Props = PluginAgentPanelProps<z.infer<typeof pdfPanelParamsSchema>>;
type Format = "pdf" | "markdown";
/** From here on the options sit beside the page instead of above it. */
const WIDE = 720;

export function PdfExportPanel(props: Props) {
  const [width, setWidth] = useState(0);
  return <PanelRoot theme={props.theme} layout={props.layout} onWidth={setWidth}>{width > 0 && <ExportView {...props} width={width} />}</PanelRoot>;
}

function ExportView({ agentId, workspaceId, params, revision, tab, width }: Props & { width: number }) {
  const ui = useUi();
  const { t, locale } = usePluginMessages();
  const agentTitle = useAgent(agentId, agent => agent.title);
  const settings = useSettings(pdfExportSettings);
  const toast = useToast();
  const { setTitle } = tab;
  const wide = width >= WIDE;
  const preview = useRpc(previewChatRpc);
  const exportPdf = useRpc(exportPdfRpc);
  const exportMarkdown = useRpc(exportMarkdownRpc);
  const previewFile = useRpc(previewFileRpc);
  const previewDownload = useRpc(previewDownloadRpc);
  const workspaceLayout = useWorkspaceLayout(workspaceId);

  const [result, setResult] = useState<ExportResult | null>(null);
  const [showOptions, setShowOptions] = useState(wide);
  const [destination, setDestination] = useState<OutputDestination["mode"]>("default");
  const [customPath, setCustomPath] = useState("");
  // Saved defaults apply until the user changes something here, even when they load late.
  const [changes, setChanges] = useState<Partial<ExportOptions>>({});
  const saved = useMemo(() => preferencesToOptions(settings.status === "ready" ? settings.values : PdfExportPreferencesSchema.parse({})),
    [settings.status, settings.status === "ready" ? settings.values : null]);
  const options = useMemo(() => ({ ...saved, ...changes }), [saved, changes]);
  const change = <Key extends keyof ExportOptions>(key: Key, value: ExportOptions[Key]) => setChanges(current => ({ ...current, [key]: value }));

  useEffect(() => {
    const title = agentTitle?.trim();
    setTitle(title ? t("plugin.panelTabTitle", { title }) : t("plugin.panelTitle"));
  }, [agentTitle, setTitle, t]);

  // Rendering takes seconds, so several quick changes lead to one new preview.
  const previewOptions = useDebounced(options, 400);
  const query = useQuery({
    queryKey: ["chat-pdf-preview", agentId, workspaceId, previewOptions, locale], enabled: settings.status !== "loading",
    queryFn: () => preview({ agentId, workspaceId, options: previewOptions, clientLocale: locale, renderMermaid: true }),
    staleTime: 10_000, placeholderData: keepPreviousData, retry: false,
  });
  const document = query.data;
  const outdated = previewOptions !== options || query.isPlaceholderData;

  const failure = (fallback: string) => (error: unknown) => toast.error(error instanceof Error ? error.message : t(fallback));
  const run = useMutation({
    mutationFn: ({ format, automatic }: { format: Format; automatic?: boolean }) => {
      if (!automatic && destination === "custom" && !customPath.trim()) throw new Error(t("panel.outputCustomRequired"));
      const input = {
        agentId, workspaceId, options: automatic ? saved : options, clientLocale: locale,
        destination: automatic ? undefined : OutputDestinationSchema.parse(destination === "custom" ? { mode: destination, path: customPath } : { mode: destination }),
      };
      // The rendered preview is reused only when it shows exactly these options.
      return format === "pdf" ? exportPdf({ ...input, previewId: automatic || outdated ? undefined : document?.previewId ?? undefined }) : exportMarkdown(input);
    },
    onSuccess: (file, { format }) => {
      setResult(file);
      toast.show(t(format === "pdf" ? "toast.saved" : "toast.savedMarkdown", { fileName: file.fileName }), { variant: "success" });
    },
    onError: (error, { format }) => failure(format === "pdf" ? "toast.exportFailed" : "toast.exportMarkdownFailed")(error),
  });
  const viewer = useMutation({
    mutationFn: async (previewId: string) => {
      const { filePath } = await previewFile({ previewId });
      workspaceLayout.open({ panelId: "paseo/file", params: { path: filePath } });
    },
    onError: failure("toast.openFailed"),
  });
  const download = useMutation({
    mutationFn: async ({ previewId, fileName }: { previewId: string; fileName: string }) => {
      if (!downloadPdfInBrowser(await previewDownload({ previewId }), fileName)) throw new Error(t("toast.downloadWebOnly"));
    },
    onError: failure("toast.downloadFailed"),
  });

  // `/export-pdf` and `/export-md` open the panel and export at once, once per request.
  const exported = useRef(-1);
  useEffect(() => {
    if (params.autoExport !== 1 || settings.status === "loading" || exported.current === revision) return;
    exported.current = revision;
    run.mutate({ format: params.autoExportFormat === "markdown" ? "markdown" : "pdf", automatic: true });
  }, [params.autoExport, params.autoExportFormat, revision, settings.status]);

  const facts = document ? [
    t("panel.messages", { count: document.messageCount }),
    document.toolCallCount > 0 && t("panel.toolCalls", { count: document.toolCallCount }),
    document.mermaidCount > 0 && t("panel.mermaid", { count: document.mermaidCount }),
  ].filter(Boolean).join(" · ") : "";
  const busy = (format: Format) => run.isPending && run.variables.format === format;
  const outputDirectory = destination === "workspace" ? document?.workspaceOutputDir : document?.defaultOutputDir;
  const noBrowser = document && !document.browserDetected;

  const optionList = <ScrollView style={wide ? { flex: 1 } : { flexGrow: 0, maxHeight: ui.touch ? 320 : 280, borderBottomWidth: 1, borderBottomColor: ui.colors.border }}
    contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: wide ? 6 : 0 }} keyboardShouldPersistTaps="handled">
    <LayoutOptions options={options} onChange={change} stacked={wide} />
    <ContentOptions options={options} onChange={change} />
    <ChoiceRow<OutputDestination["mode"]> stacked={wide || width < 420} label={t("panel.outputLocation")} value={destination} onChange={setDestination} options={[
      { value: "default", label: t("panel.outputDefault") }, { value: "workspace", label: t("panel.outputWorkspace"), disabled: !!document && !document.workspaceOutputDir }, { value: "custom", label: t("panel.outputCustom") }]} />
    {destination === "custom" ? <View style={{ gap: 5, paddingVertical: 4 }}>
      <Field label={t("panel.outputCustomPath")} value={customPath} onChangeText={setCustomPath} />
      <Text style={ui.muted}>{t("panel.outputCustomHint")}</Text>
    </View> : <Text selectable numberOfLines={2} style={{ ...ui.muted, paddingVertical: 4 }}>{outputDirectory || t("panel.outputUnavailable")}</Text>}
  </ScrollView>;

  const page = query.isError ? <Empty icon="CircleAlert" title={t("panel.previewLoadFailed")} detail={query.error.message}>
    <Button label={t("preview.retry")} onPress={() => { void query.refetch(); }} />
  </Empty> : !document ? <Spinner label={t("panel.rendering")} />
    : document.previewId && document.firstPage ? <PdfPreview key={document.previewId} previewId={document.previewId} firstPage={document.firstPage} updating={outdated || query.isRefetching}
      openViewer={() => viewer.mutate(document.previewId!)} openingViewer={viewer.isPending} downloading={download.isPending}
      onDownload={canDownloadInBrowser() ? () => download.mutate({ previewId: document.previewId!, fileName: document.suggestedFileName }) : undefined} />
      : document.html && HtmlFrame ? <HtmlFrame html={document.html} fill scrollEnabled />
        : <Empty icon="FileText" title={t("panel.htmlFrameFallback")} />;

  return <>
    <Toolbar>
      <Text numberOfLines={1} style={{ ...ui.muted, flex: 1, minWidth: 0 }}>{facts}</Text>
      <IconButton icon="SlidersHorizontal" label={t("panel.toggleOptionsA11y")} active={showOptions} onPress={() => setShowOptions(value => !value)} />
      <IconButton icon="RefreshCw" label={t("panel.refreshPreviewA11y")} busy={query.isFetching} onPress={() => { void query.refetch(); }} />
      <View style={{ flexDirection: "row", gap: 6, paddingLeft: 4, paddingRight: ui.touch ? 8 : 4 }}>
        <Button icon="FileText" label={t("panel.exportMarkdownButton")} busy={busy("markdown")} disabled={run.isPending} onPress={() => run.mutate({ format: "markdown" })} />
        <Button icon="FileDown" variant="primary" label={t("panel.exportPdfShort")} busy={busy("pdf")} disabled={run.isPending || !!noBrowser} onPress={() => run.mutate({ format: "pdf" })} />
      </View>
    </Toolbar>
    {noBrowser && <Notice tone="warning" title={t("panel.noBrowserShort")} detail={t("panel.browserWarning")} />}
    {result && <View style={{ padding: 8 }}><ExportResultBar result={result} onDismiss={() => setResult(null)} /></View>}
    {!wide && showOptions && optionList}
    <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{page}</View>
      {wide && showOptions && <View style={{ width: 280, minHeight: 0, borderLeftWidth: 1, borderLeftColor: ui.colors.border }}>{optionList}</View>}
    </View>
  </>;
}

function useDebounced<Value>(value: Value, delay: number): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
