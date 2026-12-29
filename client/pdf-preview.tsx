import { useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { previewPageRpc, type PdfPreviewPage } from "../shared/contracts";
import { usePluginMessages } from "./messages";
import { Button, IconButton, Notice, Spinner, Toolbar, useUi } from "./ui";

const ZOOM_STEPS = [1, 1.5, 2, 2.5] as const;

export function PdfPreview({ previewId, firstPage, openViewer, openingViewer, onDownload, downloading, updating }: {
  previewId: string; firstPage: PdfPreviewPage; openViewer(): void; openingViewer: boolean; onDownload?(): void; downloading?: boolean; updating?: boolean;
}) {
  const ui = useUi();
  const { t } = usePluginMessages();
  const loadPage = useRpc(previewPageRpc);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(0);
  const [width, setWidth] = useState(0);
  const typed = useRef("1");
  const requested = useQuery({
    queryKey: ["chat-pdf-page", previewId, page], queryFn: () => loadPage({ previewId, page }),
    enabled: page !== 1, staleTime: Infinity, gcTime: 5 * 60_000, retry: false,
  });
  const result = page === 1 ? firstPage : requested.data;
  const goTo = (value: string | number) => {
    const next = Number(value);
    if (Number.isInteger(next) && next >= 1 && next <= firstPage.pageCount) { typed.current = String(next); setPage(next); }
  };
  // The page stays readable instead of stretching across a very wide panel.
  const pageWidth = Math.max(100, Math.min(900, width - 24)) * ZOOM_STEPS[zoom];
  return <View style={{ flex: 1, minHeight: 0, opacity: updating ? 0.6 : 1 }}>
    <Toolbar>
      <IconButton icon="ChevronLeft" label={t("preview.previous")} disabled={page === 1} onPress={() => goTo(page - 1)} />
      <TextInput key={page} accessibilityLabel={t("preview.page")} defaultValue={String(page)} selectTextOnFocus keyboardType="number-pad" returnKeyType="go"
        onChangeText={value => { typed.current = value; }} onSubmitEditing={event => goTo(event.nativeEvent.text)} onBlur={() => goTo(typed.current)}
        style={{ width: ui.touch ? 44 : 34, height: ui.touch ? 36 : 24, paddingVertical: 0, paddingHorizontal: 4, borderRadius: 6, backgroundColor: ui.colors.surface2,
          color: ui.colors.foreground, textAlign: "center", fontSize: ui.touch ? 16 : ui.font.sm }} />
      <Text style={{ ...ui.muted, paddingHorizontal: 4, fontVariant: ["tabular-nums"] }}>/ {firstPage.pageCount}</Text>
      <IconButton icon="ChevronRight" label={t("preview.next")} disabled={page === firstPage.pageCount} onPress={() => goTo(page + 1)} />
      <View style={{ flex: 1 }} />
      <IconButton icon="ZoomOut" label={t("preview.zoomOut")} disabled={zoom === 0} onPress={() => setZoom(value => value - 1)} />
      <IconButton icon="ZoomIn" label={t("preview.zoomIn")} disabled={zoom === ZOOM_STEPS.length - 1} onPress={() => setZoom(value => value + 1)} />
      {onDownload && <IconButton icon="Download" label={t("preview.download")} busy={downloading} onPress={onDownload} />}
      <IconButton icon="Maximize2" label={t("preview.openViewer")} busy={openingViewer} onPress={openViewer} />
    </Toolbar>
    <View style={{ flex: 1, minHeight: 0, backgroundColor: ui.colors.surface1 }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {result && width > 0 ? <ScrollView key={page} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 12 }}>
        <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 12, minWidth: "100%", justifyContent: "center" }}>
          <Image accessibilityLabel={`${t("preview.page")} ${page}`} source={{ uri: result.image }} resizeMode="contain"
            style={{ width: pageWidth, height: pageWidth * result.height / result.width, backgroundColor: "#ffffff" }} />
        </ScrollView>
      </ScrollView> : requested.isError ? <Notice tone="danger" title={t("panel.previewLoadFailed")} detail={requested.error.message}>
        <Button label={t("preview.retry")} onPress={() => { void requested.refetch(); }} />
      </Notice> : <Spinner label={t("panel.rendering")} />}
    </View>
  </View>;
}
