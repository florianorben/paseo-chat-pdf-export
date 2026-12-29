import type { ExportOptions, ExportTheme, PageFormat, ToolCallMode } from "../shared/contracts";
import { usePluginMessages } from "./messages";
import { ChoiceRow, SwitchRow } from "./ui";

type Change = <Key extends keyof ExportOptions>(key: Key, value: ExportOptions[Key]) => void;
type Props = { options: ExportOptions; onChange: Change; stacked?: boolean };
type Locale = "auto" | "en-US" | "de-DE";

export function LayoutOptions({ options, onChange, stacked }: Props) {
  const { t } = usePluginMessages();
  const locale: Locale = options.locale === "de-DE" || options.locale === "en-US" ? options.locale : "auto";
  return <>
    <ChoiceRow<ExportTheme> stacked={stacked} label={t("panel.styleLabel")} value={options.theme} onChange={value => onChange("theme", value)}
      options={[{ value: "light", label: t("common.light") }, { value: "dark", label: t("common.dark") }]} />
    <ChoiceRow<PageFormat> stacked={stacked} label={t("panel.formatLabel")} value={options.pageFormat} onChange={value => onChange("pageFormat", value)}
      options={[{ value: "A4", label: t("common.a4") }, { value: "Letter", label: t("common.letter") }]} />
    <ChoiceRow<Locale> stacked={stacked} label={t("panel.languageLabel")} value={locale} onChange={value => onChange("locale", value)}
      options={[{ value: "auto", label: t("common.auto") }, { value: "en-US", label: t("common.langEnShort") }, { value: "de-DE", label: t("common.langDeShort") }]} />
    <ChoiceRow<ToolCallMode> stacked={stacked} label={t("panel.toolsLabel")} value={options.includeToolCalls} onChange={value => onChange("includeToolCalls", value)}
      options={[{ value: "none", label: t("common.off") }, { value: "compact", label: t("common.compact") }, { value: "detailed", label: t("common.detailed") }]} />
  </>;
}

const SWITCHES = [
  ["includeTimestamps", "panel.chipTimestamps"], ["includeReasoning", "panel.chipReasoning"], ["includeDateDividers", "panel.chipDateDividers"],
  ["includeHeader", "panel.chipHeader"], ["includeTurnMetrics", "panel.chipTurnMetrics"], ["includeSystemEvents", "panel.chipSystemEvents"],
  ["includeImages", "panel.chipImages"], ["renderMath", "panel.chipMath"], ["includePageNumbers", "panel.chipPageNumbers"],
] as const;

/** `limit` shows only the most used switches, for the quick export popover. */
export function ContentOptions({ options, onChange, limit = SWITCHES.length }: Props & { limit?: number }) {
  const { t } = usePluginMessages();
  return <>{SWITCHES.slice(0, limit).map(([key, label]) => <SwitchRow key={key} label={t(label)} value={options[key]} onChange={value => onChange(key, value)} />)}</>;
}
