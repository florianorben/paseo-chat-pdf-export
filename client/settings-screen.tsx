import {
  useRpc,
  useSettings,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  checkEnvironmentRpc,
  pdfExportSettings,
  type ExportTheme,
  type PageFormat,
  type PdfExportPreferences,
  type ToolCallMode,
  type UiLanguage,
} from "../shared/contracts";
import { usePluginMessages } from "./messages";

export function PdfExportSettingsScreen({ theme }: PluginSurfaceProps) {
  const { t } = usePluginMessages();
  const settings = useSettings(pdfExportSettings);
  const checkEnv = useRpc(checkEnvironmentRpc);
  const toast = useToast();

  const [draftOutputDir, setDraftOutputDir] = useState("");
  const [draftBrowserPath, setDraftBrowserPath] = useState("");
  const syncedRevision = useRef<string | null>(null);

  useEffect(() => {
    if (settings.status === "ready" && syncedRevision.current !== settings.revision) {
      syncedRevision.current = settings.revision;
      setDraftOutputDir(settings.values.outputDir);
      setDraftBrowserPath(settings.values.browserPath);
    }
  }, [settings]);

  const envQuery = useQuery({
    queryKey: [
      "chat-pdf-env",
      settings.status === "ready" ? settings.values.browserPath : "",
    ],
    queryFn: () =>
      checkEnv({
        browserPath: settings.status === "ready" ? settings.values.browserPath : undefined,
      }),
    enabled: settings.status === "ready",
  });

  if (settings.status === "loading") {
    return <Loading />;
  }

  if (settings.status === "invalid" || settings.status === "error") {
    return (
      <SettingsSection title={t("settings.invalidSection")}>
        <SettingsCard>
          <SettingsAction
            label={t("settings.invalidLabel")}
            hint={settings.error}
            actionLabel={t("common.reset")}
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  const values = settings.values;
  const revision = settings.revision;

  const patch = async (partial: Partial<PdfExportPreferences>) => {
    const ok = await settings.save({ ...values, ...partial }, revision);
    if (!ok) toast.error(t("toast.settingsFailed"));
    return ok;
  };

  const sm = theme.fontSize?.sm ?? 12;

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection title={t("settings.sectionAppearance")}>
        <SettingsCard>
          <SettingsSelect<ExportTheme>
            label={t("settings.themeLabel")}
            hint={t("settings.themeHint")}
            value={values.theme}
            options={[
              { value: "light", label: t("common.lightPrint") },
              { value: "dark", label: t("common.dark") },
            ]}
            onValueChange={(themeValue) => void patch({ theme: themeValue })}
          />
          <SettingsSelect<PageFormat>
            label={t("settings.pageFormatLabel")}
            value={values.pageFormat}
            options={[
              { value: "A4", label: t("common.a4Full") },
              { value: "Letter", label: t("common.letterFull") },
            ]}
            onValueChange={(pageFormat) => void patch({ pageFormat })}
          />
          <SettingsSelect<UiLanguage>
            label={t("settings.uiLanguageLabel")}
            hint={t("settings.uiLanguageHint")}
            value={values.uiLanguage}
            options={[
              { value: "auto", label: t("settings.uiLanguageAuto") },
              { value: "en", label: t("settings.uiLanguageEn") },
              { value: "de", label: t("settings.uiLanguageDe") },
            ]}
            onValueChange={(uiLanguage) => void patch({ uiLanguage })}
          />
          <SettingsSelect<string>
            label={t("settings.languageLabel")}
            value={values.locale}
            options={[
              { value: "auto", label: t("settings.languageAuto") },
              { value: "en-US", label: t("settings.languageEn") },
              { value: "de-DE", label: t("settings.languageDe") },
            ]}
            onValueChange={(locale) => void patch({ locale })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionContent")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settings.timestampsLabel")}
            hint={t("settings.timestampsHint")}
            value={values.includeTimestamps}
            onValueChange={(includeTimestamps) => void patch({ includeTimestamps })}
          />
          <SettingsSwitch
            label={t("settings.dateDividersLabel")}
            hint={t("settings.dateDividersHint")}
            value={values.includeDateDividers}
            onValueChange={(includeDateDividers) => void patch({ includeDateDividers })}
          />
          <SettingsSwitch
            label={t("settings.headerLabel")}
            hint={t("settings.headerHint")}
            value={values.includeHeader}
            onValueChange={(includeHeader) => void patch({ includeHeader })}
          />
          <SettingsSelect<ToolCallMode>
            label={t("settings.toolCallsLabel")}
            hint={t("settings.toolCallsHint")}
            value={values.includeToolCalls}
            options={[
              { value: "compact", label: t("common.compact") },
              { value: "detailed", label: t("common.detailed") },
              { value: "none", label: t("settings.toolCallsHide") },
            ]}
            onValueChange={(includeToolCalls) => void patch({ includeToolCalls })}
          />
          <SettingsSwitch label={t("settings.pageNumbersLabel")} hint={t("settings.pageNumbersHint")}
            value={values.includePageNumbers} onValueChange={(includePageNumbers) => void patch({ includePageNumbers })} />
          <SettingsSwitch
            label={t("settings.reasoningLabel")}
            value={values.includeReasoning}
            onValueChange={(includeReasoning) => void patch({ includeReasoning })}
          />
          <SettingsSwitch
            label={t("settings.turnMetricsLabel")}
            hint={t("settings.turnMetricsHint")}
            value={values.includeTurnMetrics}
            onValueChange={(includeTurnMetrics) => void patch({ includeTurnMetrics })}
          />
          <SettingsSwitch
            label={t("settings.systemEventsLabel")}
            hint={t("settings.systemEventsHint")}
            value={values.includeSystemEvents}
            onValueChange={(includeSystemEvents) => void patch({ includeSystemEvents })}
          />
          <SettingsSwitch
            label={t("settings.imagesLabel")}
            hint={t("settings.imagesHint")}
            value={values.includeImages}
            onValueChange={(includeImages) => void patch({ includeImages })}
          />
          <SettingsSwitch
            label={t("settings.mathLabel")}
            hint={t("settings.mathHint")}
            value={values.renderMath}
            onValueChange={(renderMath) => void patch({ renderMath })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionOutput")}>
        <SettingsCard>
          <SettingsInput
            label={t("settings.outputDirLabel")}
            hint={t("settings.outputDirHint", {
              defaultDir: envQuery.data?.defaultOutputDir ?? "~/Downloads",
            })}
            initialValue={values.outputDir}
            placeholder="~/Downloads"
            onChangeText={setDraftOutputDir}
          />
          {draftOutputDir !== values.outputDir ? (
            <SettingsAction
              label={t("settings.saveOutputDir")}
              actionLabel={t("common.save")}
              disabled={settings.saving}
              onPress={async () => {
                if (await patch({ outputDir: draftOutputDir.trim() })) toast.show(t("toast.outputDirSaved"), { variant: "success" });
              }}
            />
          ) : null}
          <SettingsSwitch
            label={t("settings.openAfterExportLabel")}
            hint={t("settings.openAfterExportHint")}
            value={values.openAfterExport}
            onValueChange={(openAfterExport) => void patch({ openAfterExport })}
          />
          <SettingsSwitch
            label={t("settings.showPillLabel")}
            hint={t("settings.showPillHint")}
            value={values.showComposerPill}
            onValueChange={(showComposerPill) => void patch({ showComposerPill })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionEngine")}>
        <SettingsCard>
          <SettingsRow
            label={t("settings.detectedBrowserLabel")}
            hint={t("settings.detectedBrowserHint")}
          >
            <Text
              style={{
                color: envQuery.data?.browserPath
                  ? theme.colors.statusSuccess
                  : theme.colors.statusDanger,
                fontSize: sm,
              }}
            >
              {envQuery.isPending
                ? t("settings.checking")
                : envQuery.data?.browserPath ?? t("settings.noBrowserFound")}
            </Text>
          </SettingsRow>
          <SettingsInput
            label={t("settings.customBrowserLabel")}
            hint={t("settings.customBrowserHint")}
            initialValue={values.browserPath}
            placeholder="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
            onChangeText={setDraftBrowserPath}
          />
          {draftBrowserPath !== values.browserPath ? (
            <SettingsAction
              label={t("settings.saveBrowserPath")}
              actionLabel={t("common.save")}
              disabled={settings.saving}
              onPress={async () => {
                if (!await patch({ browserPath: draftBrowserPath.trim() })) return;
                void envQuery.refetch();
                toast.show(t("toast.browserPathSaved"), { variant: "success" });
              }}
            />
          ) : null}
          <SettingsAction
            label={t("settings.resetDefaultsLabel")}
            actionLabel={t("common.reset")}
            disabled={settings.saving}
            onPress={async () => {
              const ok = await settings.reset();
              if (ok) toast.show(t("toast.settingsReset"), { variant: "success" });
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
