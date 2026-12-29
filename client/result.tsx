import { Text, View } from "react-native";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation } from "@tanstack/react-query";
import { downloadPdfRpc, openExportedFileRpc } from "../shared/contracts";
import { formatBytes } from "./format";
import { usePluginMessages } from "./messages";
import { IconButton, useUi } from "./ui";
import { canDownloadInBrowser, downloadFileInBrowser } from "./web";

export type ExportResult = { filePath: string; fileName: string; sizeBytes: number };

/** The finished file with everything one can do with it. */
export function ExportResultBar({ result, onDismiss }: { result: ExportResult; onDismiss?(): void }) {
  const ui = useUi();
  const { t } = usePluginMessages();
  const toast = useToast();
  const openFile = useRpc(openExportedFileRpc);
  const download = useRpc(downloadPdfRpc);
  const fail = (fallback: string) => (error: unknown) => toast.error(error instanceof Error ? error.message : t(fallback));
  const opening = useMutation({
    mutationFn: async (revealInFolder: boolean) => {
      const { ok } = await openFile({ filePath: result.filePath, revealInFolder });
      if (!ok) throw new Error(t("toast.openFailed"));
    },
    onError: fail("toast.openFailed"),
  });
  const downloading = useMutation({
    mutationFn: async () => {
      const bytes = await download({ filePath: result.filePath });
      const mime = result.fileName.toLowerCase().endsWith(".md") ? "text/markdown;charset=utf-8" : "application/pdf";
      if (!downloadFileInBrowser(bytes, result.fileName, mime)) throw new Error(t("toast.downloadWebOnly"));
    },
    onError: fail("toast.downloadFailed"),
  });
  return <View accessibilityLiveRegion="polite" style={{ borderWidth: 1, borderColor: ui.colors.border, borderRadius: 8, backgroundColor: ui.colors.surface1, paddingLeft: 10, paddingRight: 4, paddingVertical: 4 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon name="CircleCheck" size={14} color={ui.colors.statusSuccess} />
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 4 }}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={ui.small}>{result.fileName}</Text>
        <Text numberOfLines={1} ellipsizeMode="middle" selectable style={ui.muted}>{formatBytes(result.sizeBytes)} · {result.filePath}</Text>
      </View>
      {onDismiss && <IconButton icon="X" label={t("common.close")} onPress={onDismiss} />}
    </View>
    <View style={{ flexDirection: "row", marginLeft: ui.touch ? -12 : -5 }}>
      <IconButton icon="ExternalLink" label={t("common.open")} busy={opening.isPending && !opening.variables} onPress={() => opening.mutate(false)} />
      <IconButton icon="FolderOpen" label={t("common.revealInFolder")} busy={opening.isPending && opening.variables} onPress={() => opening.mutate(true)} />
      {canDownloadInBrowser() && <IconButton icon="Download" label={t("common.download")} busy={downloading.isPending} onPress={() => downloading.mutate()} />}
      <IconButton icon="Copy" label={t("common.copyPath")} onPress={() => {
        void copyText(result.filePath).then(() => toast.show(t("toast.pathCopied"), { variant: "success" })).catch(() => toast.error(t("toast.copyFailed")));
      }} />
    </View>
  </View>;
}
