import type { AgentTimelineItem, ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import type { ExportOptions } from "../shared/contracts";
import {
  formatDateHeading,
  formatDateKey,
  formatDateTime,
  formatProviderName,
  formatTime,
  isGerman,
  resolveLocale,
  summarizeToolCall,
  truncateText,
} from "./html-renderer";
import type { ExportedChatData, TimelineEntry } from "./timeline";

export interface RenderedChatMarkdown {
  markdown: string;
  title: string;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  toolCallCount: number;
}

function statusSymbol(status: ToolCallTimelineItem["status"]): string {
  switch (status) {
    case "completed":
      return "✓";
    case "failed":
      return "✗";
    case "canceled":
      return "⊘";
    case "running":
      return "…";
  }
}

function fencedBlock(content: string, lang = ""): string {
  const longestBackticks = Math.max(0, ...(content.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(Math.max(3, longestBackticks + 1));
  return `${fence}${lang}\n${content}\n${fence}`;
}

function extractPluginText(item: Extract<AgentTimelineItem, { type: "plugin" }>): string | null {
  const data = item.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const candidate =
      typeof record.markdown === "string"
        ? record.markdown
        : typeof record.text === "string"
          ? record.text
          : typeof record.message === "string"
            ? record.message
            : null;
    if (candidate && candidate.trim()) return candidate.trim();
  }
  return null;
}

export function renderChatToMarkdown(
  data: ExportedChatData,
  options: ExportOptions,
): RenderedChatMarkdown {
  const locale = resolveLocale(options.locale);
  const de = isGerman(locale);
  const title = (options.customTitle?.trim() || data.meta.title || "Paseo Chat").trim();

  let userMessageCount = 0;
  let assistantMessageCount = 0;
  let toolCallCount = 0;

  const sections: string[] = [];
  let lastDateKey = "";

  const maybePushDateDivider = (timestamp: string) => {
    if (!options.includeDateDividers) return;
    const key = formatDateKey(timestamp);
    if (key && key !== lastDateKey) {
      lastDateKey = key;
      const heading = formatDateHeading(timestamp, locale);
      if (heading) {
        sections.push(`---\n\n## ${heading}`);
      }
    }
  };

  let pendingToolEntries: TimelineEntry[] = [];

  const flushTools = () => {
    if (pendingToolEntries.length === 0) return;
    if (options.includeToolCalls === "none") {
      pendingToolEntries = [];
      return;
    }

    const detailed = options.includeToolCalls === "detailed";
    const groupTitle = de
      ? pendingToolEntries.length === 1
        ? "Tool-Aufruf"
        : `${pendingToolEntries.length} Tool-Aufrufe`
      : pendingToolEntries.length === 1
        ? "Tool call"
        : `${pendingToolEntries.length} tool calls`;

    const lines: string[] = [`<details>`, `<summary>${groupTitle}</summary>`, ""];

    for (const entry of pendingToolEntries) {
      const tc = entry.item as ToolCallTimelineItem;
      const { kindLabel, summary, detailText } = summarizeToolCall(tc, locale, !detailed);
      const timeSuffix = options.includeTimestamps ? ` *(${formatTime(entry.timestamp, locale)})*` : "";
      lines.push(`- ${statusSymbol(tc.status)} **${kindLabel}** \`${summary.replace(/`/g, "\\`")}\`${timeSuffix}`);

      if (detailed && detailText) {
        lines.push("", fencedBlock(detailText, "text"), "");
      }

      const errorText =
        tc.status === "failed" && tc.error
          ? typeof tc.error === "string"
            ? tc.error
            : JSON.stringify(tc.error)
          : null;
      if (errorText) {
        lines.push("", fencedBlock(truncateText(errorText, 1200, locale), "text"), "");
      }
    }

    lines.push("", `</details>`);
    sections.push(lines.join("\n"));
    pendingToolEntries = [];
  };

  for (const entry of data.entries) {
    const item = entry.item;

    if (item.type === "tool_call") {
      toolCallCount += 1;
      if (options.includeToolCalls !== "none") {
        maybePushDateDivider(entry.timestamp);
        pendingToolEntries.push(entry);
      }
      continue;
    }

    flushTools();

    const timeSuffix = options.includeTimestamps ? ` · ${formatTime(entry.timestamp, locale)}` : "";

    switch (item.type) {
      case "user_message": {
        userMessageCount += 1;
        maybePushDateDivider(entry.timestamp);
        const parts: string[] = [`### ${de ? "Du" : "You"}${timeSuffix}`];
        const text = (item.text || "").trim();
        if (text) parts.push(text);

        if (options.includeImages && item.images && item.images.length > 0) {
          const imageLines = item.images.map(
            (img) => `- ![${img.fileName}](${img.path})`,
          );
          parts.push(imageLines.join("\n"));
        }

        sections.push(parts.join("\n\n"));
        break;
      }

      case "assistant_message": {
        assistantMessageCount += 1;
        maybePushDateDivider(entry.timestamp);
        const assistantLabel = formatProviderName(entry.provider || data.meta.provider);
        const parts: string[] = [`### ${assistantLabel}${timeSuffix}`];
        const text = (item.text || "").trim();
        if (text) parts.push(text);

        if (options.includeTurnMetrics && entry.turnMetrics && entry.turnMetrics.length > 0) {
          const metricsLine = entry.turnMetrics.map((m) => `${m.label}: **${m.value}**`).join(" · ");
          parts.push(`*${metricsLine}*`);
        }

        sections.push(parts.join("\n\n"));
        break;
      }

      case "reasoning": {
        if (!options.includeReasoning || !item.text.trim()) break;
        maybePushDateDivider(entry.timestamp);
        const label = `${de ? "Gedankengang" : "Reasoning"}${timeSuffix}`;
        sections.push(`<details>\n<summary>${label}</summary>\n\n${item.text.trim()}\n\n</details>`);
        break;
      }

      case "todo": {
        if (!options.includeSystemEvents || item.items.length === 0) break;
        maybePushDateDivider(entry.timestamp);
        const rows = item.items.map((task) => {
          const done = task.completed || task.status === "completed";
          return `- [${done ? "x" : " "}] ${task.text}`;
        });
        sections.push(`#### ${de ? "Aufgabenliste" : "Tasks"}${timeSuffix}\n\n${rows.join("\n")}`);
        break;
      }

      case "error": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        sections.push(`> **${de ? "Fehler" : "Error"}${timeSuffix}:** ${item.message}`);
        break;
      }

      case "notification": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        sections.push(`> ${item.message}${timeSuffix ? ` *(${formatTime(entry.timestamp, locale)})*` : ""}`);
        break;
      }

      case "compaction": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        const label = de
          ? `Kontext komprimiert${item.preTokens ? ` (${item.preTokens.toLocaleString(locale)} Tokens)` : ""}`
          : `Context compacted${item.preTokens ? ` (${item.preTokens.toLocaleString(locale)} tokens)` : ""}`;
        sections.push(`> ${label}${timeSuffix ? ` *(${formatTime(entry.timestamp, locale)})*` : ""}`);
        break;
      }

      case "provider_switch": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        const from = `${formatProviderName(item.fromProvider)}${item.fromModel ? ` (${item.fromModel})` : ""}`;
        const to = `${formatProviderName(item.toProvider)}${item.toModel ? ` (${item.toModel})` : ""}`;
        const label = de ? `Provider gewechselt: ${from} → ${to}` : `Switched provider: ${from} → ${to}`;
        sections.push(`> ${label}${timeSuffix ? ` *(${formatTime(entry.timestamp, locale)})*` : ""}`);
        break;
      }

      case "plugin": {
        if (!options.includeSystemEvents) break;
        const text = extractPluginText(item);
        if (!text) break;
        maybePushDateDivider(entry.timestamp);
        sections.push(`### ${item.pluginId} · ${item.kind}${timeSuffix}\n\n${text}`);
        break;
      }
    }
  }

  flushTools();

  const messageCount = userMessageCount + assistantMessageCount;
  const outputBlocks: string[] = [];

  if (options.includeHeader) {
    const providerBadge = `${formatProviderName(data.meta.provider)}${data.meta.model ? ` · ${data.meta.model}` : ""}`;
    const metaLines: string[] = [`# ${title}`, ""];
    metaLines.push(`- **Provider:** ${providerBadge}`);
    if (data.meta.workspaceName) {
      metaLines.push(`- **Workspace:** ${data.meta.workspaceName}`);
    }
    metaLines.push(
      `- **${de ? "Nachrichten" : "Messages"}:** ${messageCount} (${userMessageCount} ${de ? "Du" : "You"} / ${assistantMessageCount} ${de ? "Antworten" : "Replies"})`,
    );
    if (data.meta.firstTimestamp) {
      const range =
        data.meta.lastTimestamp && data.meta.lastTimestamp !== data.meta.firstTimestamp
          ? `${formatDateTime(data.meta.firstTimestamp, locale)} – ${formatDateTime(data.meta.lastTimestamp, locale)}`
          : formatDateTime(data.meta.firstTimestamp, locale);
      metaLines.push(`- **${de ? "Zeitraum" : "Timeframe"}:** ${range}`);
    }
    metaLines.push(`- **${de ? "Exportiert" : "Exported"}:** ${formatDateTime(data.meta.exportedAt, locale)}`);
    if (data.meta.cwd) {
      metaLines.push(`- **${de ? "Pfad" : "Path"}:** \`${data.meta.cwd}\``);
    }
    outputBlocks.push(metaLines.join("\n"));
  }

  if (sections.length > 0) {
    outputBlocks.push(sections.join("\n\n"));
  } else {
    outputBlocks.push(
      de ? "*Dieser Chat enthält noch keine Nachrichten.*" : "*This chat has no messages yet.*",
    );
  }

  return {
    markdown: `${outputBlocks.join("\n\n")}\n`,
    title,
    messageCount,
    userMessageCount,
    assistantMessageCount,
    toolCallCount,
  };
}
