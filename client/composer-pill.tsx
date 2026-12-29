import {
  useRpc, useSettings,
  type PluginClientContext, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import {
  exportMarkdownRpc, exportPdfRpc, pdfExportSettings, PdfExportPreferencesSchema, preferencesToOptions, type ExportOptions,
} from "../shared/contracts";
import { usePluginMessages } from "./messages";
import { ContentOptions, LayoutOptions } from "./options";
import { ExportResultBar, type ExportResult } from "./result";
import { Button, IconButton, UiProvider, useUi } from "./ui";

export function createPdfExportPill(client: PluginClientContext) {
  function ExportPopover(props: PluginComposerPillPopoverProps) {
    return <UiProvider theme={props.theme} layout={props.layout}><QuickExport {...props} /></UiProvider>;
  }

  function QuickExport({ workspaceId, agentId, close }: PluginComposerPillPopoverProps) {
    const ui = useUi();
    const { t, locale } = usePluginMessages();
    const settings = useSettings(pdfExportSettings);
    const toast = useToast();
    const exportPdf = useRpc(exportPdfRpc);
    const exportMarkdown = useRpc(exportMarkdownRpc);
    const [result, setResult] = useState<ExportResult | null>(null);
    // Saved defaults apply until the user changes something here, even when they load late.
    const [changes, setChanges] = useState<Partial<ExportOptions>>({});
    const saved = settings.status === "ready" ? settings.values : PdfExportPreferencesSchema.parse({});
    const options = { ...preferencesToOptions(saved), ...changes };
    const change = <Key extends keyof ExportOptions>(key: Key, value: ExportOptions[Key]) => setChanges(current => ({ ...current, [key]: value }));

    const run = useMutation({
      mutationFn: (format: "pdf" | "markdown") => (format === "pdf" ? exportPdf : exportMarkdown)({ agentId, workspaceId, options, clientLocale: locale }),
      onSuccess: (file, format) => {
        setResult(file);
        toast.show(t(format === "pdf" ? "toast.saved" : "toast.savedMarkdown", { fileName: file.fileName }), { variant: "success" });
      },
      onError: (error, format) => toast.error(error instanceof Error ? error.message : t(format === "pdf" ? "toast.exportFailed" : "toast.exportMarkdownFailed")),
    });
    const busy = (format: "pdf" | "markdown") => run.isPending && run.variables === format;
    const openPanel = () => {
      close();
      const layout = client.workspaceLayout(workspaceId);
      layout.focus(layout.open({ panelId: "pdf-export", params: { agentId } }).tabId);
    };

    return <View style={{ flex: 1, minHeight: 0, minWidth: ui.touch ? undefined : 340 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: ui.touch ? 0 : 6, minHeight: ui.touch ? 48 : 36 }}>
        {/* The compact sheet already carries the plugin's title. */}
        <Text numberOfLines={1} style={{ ...(ui.layout.compact ? ui.muted : ui.text), flex: 1, minWidth: 0 }}>{t(ui.layout.compact ? "popover.openPreview" : "popover.title")}</Text>
        <IconButton icon="Eye" label={t("popover.openPreview")} onPress={openPanel} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }}>
        <LayoutOptions options={options} onChange={change} />
        <ContentOptions options={options} onChange={change} limit={2} />
      </ScrollView>
      <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: ui.colors.border }}>
        {result && <ExportResultBar result={result} onDismiss={() => setResult(null)} />}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Button icon="FileDown" variant="primary" label={t("panel.exportButton")} busy={busy("pdf")} disabled={run.isPending} onPress={() => run.mutate("pdf")} />
          <Button icon="FileText" label={t("panel.exportMarkdownButton")} busy={busy("markdown")} disabled={run.isPending} onPress={() => run.mutate("markdown")} />
        </View>
      </View>
    </View>;
  }

  return function PdfExportPill({ workspaceId, agentId, openPopover }: PluginComposerPillItemProps) {
    const { t } = usePluginMessages();
    const settings = useSettings(pdfExportSettings);
    if (!workspaceId || !agentId || (settings.status === "ready" && !settings.values.showComposerPill)) return null;
    return <ComposerPill icon="FileDown" label={t("plugin.pillLabel")} title={t("plugin.pillTooltip")} onPress={() => openPopover(ExportPopover)} />;
  };
}
