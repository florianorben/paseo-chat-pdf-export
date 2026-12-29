import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import type { AgentTimelineItem, ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import { Marked, type Tokens } from "marked";
import type { ExportOptions, ExportTheme } from "../shared/contracts";
import { GENUI_BLOCK_KIND, GENUI_PLUGIN_ID, GENUI_TEXT_KIND, genUiTheme, type GenUiBlockSpec } from "./genui";
import { createMathExtension, loadKatexCss, MATH_CODE_LANGS, renderTex, type MathState } from "./math";
import { loadPluginModule, resolvePluginAsset } from "./resolve-pkg";
import type { ExportedChatData, TimelineEntry } from "./timeline";

interface HighlightJsApi {
  getLanguage(name: string): unknown;
  highlight(code: string, options: { language: string; ignoreIllegals?: boolean }): { value: string };
  highlightAuto(code: string): { value: string; language?: string };
}

let cachedHljs: HighlightJsApi | null = null;
function getHljs(): HighlightJsApi {
  if (!cachedHljs) {
    const mod = loadPluginModule<HighlightJsApi & { default?: HighlightJsApi }>("highlight.js");
    cachedHljs = mod.default ?? mod;
  }
  return cachedHljs;
}

const MAX_EMBED_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_DETAIL_CHARS = 4000;
export const MAX_COMPACT_SUMMARY_CHARS = 140;

export interface MermaidDiagramSpec {
  id: string;
  hash: string;
  code: string;
}

export interface RenderedChatHtml {
  html: string;
  title: string;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  toolCallCount: number;
  mermaidDiagrams: MermaidDiagramSpec[];
  genuiBlocks: GenUiBlockSpec[];
}

export interface RenderHtmlContext {
  mermaidScriptUrl?: string | null;
  preRenderedMermaidSvgs?: ReadonlyMap<string, string>;
  forPreview?: boolean;
  /** Set when the page can draw Generative UI blocks; `scriptUrl` is relative to the document. */
  genui?: { scriptUrl: string; token: string } | null;
}

let cachedLightHljsCss: string | null = null;
let cachedDarkHljsCss: string | null = null;

function loadHljsCss(theme: ExportTheme): string {
  if (theme === "dark") {
    if (cachedDarkHljsCss !== null) return cachedDarkHljsCss;
    const cssPath = resolvePluginAsset("highlight.js/styles/github-dark.min.css");
    cachedDarkHljsCss = cssPath ? readFileSync(cssPath, "utf8") : "";
    return cachedDarkHljsCss;
  }
  if (cachedLightHljsCss !== null) return cachedLightHljsCss;
  const cssPath = resolvePluginAsset("highlight.js/styles/github.min.css");
  cachedLightHljsCss = cssPath ? readFileSync(cssPath, "utf8") : "";
  return cachedLightHljsCss;
}

export function hashMermaidDiagram(code: string, theme: ExportTheme): string {
  return createHash("sha256").update(`${theme}\n${code.trim()}`).digest("hex").slice(0, 20);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function safeHref(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  if (/^(https?:|mailto:|tel:|#)/i.test(trimmed)) return trimmed;
  return null;
}

function mimeFromExt(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

function readImageAsDataUri(filePath: string, mimeType?: string): string | null {
  try {
    if (!existsSync(filePath)) return null;
    const stats = statSync(filePath);
    if (!stats.isFile() || stats.size > MAX_EMBED_IMAGE_BYTES) return null;
    const data = readFileSync(filePath);
    const mime = mimeType || mimeFromExt(filePath);
    return `data:${mime};base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}

export function resolveLocale(locale: string): string {
  const trimmed = locale.trim();
  if (!trimmed || trimmed.toLowerCase() === "auto") {
    return "en-US";
  }
  try {
    new Intl.DateTimeFormat(trimmed);
    return trimmed;
  } catch {
    return "en-US";
  }
}

export function isGerman(locale: string): boolean {
  return locale.toLowerCase().startsWith("de");
}

export function formatDateHeading(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatProviderName(provider: string): string {
  if (!provider) return "Assistant";
  const lower = provider.toLowerCase();
  if (lower === "claude") return "Claude";
  if (lower === "codex") return "Codex";
  if (lower === "antigravity") return "Antigravity";
  if (lower === "copilot") return "GitHub Copilot";
  if (lower === "opencode") return "OpenCode";
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function truncateText(text: string, maxChars: number, locale: string): string {
  if (text.length <= maxChars) return text;
  const remaining = text.length - maxChars;
  const note = isGerman(locale)
    ? `${remaining} weitere Zeichen gekürzt`
    : `${remaining} more characters truncated`;
  return `${text.slice(0, maxChars)}\n… (${note})`;
}

export function formatCompactSummary(
  text: string,
  suffix = "",
  maxChars = MAX_COMPACT_SUMMARY_CHARS,
): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const full = `${collapsed}${suffix}`;
  if (full.length <= maxChars) return full;
  const budget = Math.max(24, maxChars - suffix.length - 1);
  return `${collapsed.slice(0, budget).trimEnd()}…${suffix}`;
}

/** The page script draws into `.genui-mount`; the source below it shows only when that fails. */
function renderGenUiBlock(language: "ui" | "app", code: string, blocks: GenUiBlockSpec[]): string {
  const id = `genui-${blocks.length + 1}`;
  blocks.push({ id, language, code });
  return `<div class="genui-block" data-genui-id="${id}"><div class="genui-mount"></div><div class="code-block genui-source"><div class="code-header"><span>${language}</span></div><pre><code class="hljs">${escapeHtml(code)}</code></pre></div></div>`;
}

type GenUiItem = { kind: "text"; text: string } | { kind: "block"; language: "ui" | "app"; code: string };

function readGenUiItem(item: Extract<AgentTimelineItem, { type: "plugin" }>): GenUiItem | null {
  if (item.pluginId !== GENUI_PLUGIN_ID || !item.data || typeof item.data !== "object") return null;
  const { text, code, language } = item.data as Record<string, unknown>;
  if (item.kind === GENUI_TEXT_KIND && typeof text === "string") return { kind: "text", text };
  if (item.kind === GENUI_BLOCK_KIND && typeof code === "string") {
    return { kind: "block", language: language === "app" ? "app" : "ui", code };
  }
  return null;
}

/** The answer and spec of a successful render_ui call of the Generative UI plugin. */
function readRenderUiCall(item: ToolCallTimelineItem): { answer: string; spec: string } | null {
  if (item.status !== "completed") return null;
  if (item.mcp ? item.mcp.tool !== "render_ui" : !/^(mcp__paseo__|paseo[./])?render_ui$/.test(item.name)) return null;
  const input = item.detail.type === "unknown" ? item.detail.input : null;
  if (!input || typeof input !== "object") return null;
  const { answer, spec } = input as { answer?: unknown; spec?: unknown };
  return typeof spec === "string" ? { answer: typeof answer === "string" ? answer : "", spec } : null;
}

function createMarkdownRenderer(
  options: ExportOptions,
  mermaidDiagrams: MermaidDiagramSpec[],
  context: RenderHtmlContext,
  mathState: MathState = { used: false },
  genuiBlocks: GenUiBlockSpec[] | null = null,
): Marked {
  const marked = new Marked({
    gfm: true,
    breaks: false,
  });

  const de = isGerman(options.locale);

  if (options.renderMath) {
    marked.use(createMathExtension(mathState));
  }

  marked.use({
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag): string {
        // Escape raw HTML so snippets like <div class="foo"> render literally and safely.
        return escapeHtml(text);
      },

      code({ text, lang }: Tokens.Code): string {
        const normalizedLang = (lang ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";

        if (options.renderMath && MATH_CODE_LANGS.has(normalizedLang)) {
          // ```math / ```katex always render (errors shown inline); ```latex / ```tex only
          // when KaTeX accepts it, so full LaTeX documents stay highlighted source code.
          const lenient = normalizedLang === "math" || normalizedLang === "katex";
          const mathHtml = renderTex(text, true, !lenient);
          if (mathHtml !== null) {
            mathState.used = true;
            return `<div class="math-display">${mathHtml}</div>`;
          }
        }

        if (normalizedLang === "mermaid") {
          const hash = hashMermaidDiagram(text, options.theme);
          const id = `mermaid-${mermaidDiagrams.length + 1}`;
          mermaidDiagrams.push({ id, hash, code: text });

          const preRenderedSvg = context.preRenderedMermaidSvgs?.get(hash);
          if (preRenderedSvg) {
            return `<figure class="mermaid-figure" data-mermaid-id="${id}">
              <div class="mermaid-svg-wrap">${preRenderedSvg}</div>
            </figure>`;
          }

          if (context.mermaidScriptUrl) {
            return `<figure class="mermaid-figure" data-mermaid-id="${id}">
              <div class="mermaid-pending" data-mermaid-id="${id}" data-mermaid-code="${escapeAttribute(text)}"></div>
            </figure>`;
          }

          return `<figure class="mermaid-figure mermaid-fallback" data-mermaid-id="${id}">
            <div class="code-header"><span>mermaid (${de ? "Diagramm-Quelle" : "Diagram source"})</span></div>
            <pre><code class="hljs">${escapeHtml(text)}</code></pre>
          </figure>`;
        }

        if (genuiBlocks && (normalizedLang === "ui" || normalizedLang === "app")) {
          return renderGenUiBlock(normalizedLang, text, genuiBlocks);
        }

        let highlighted: string;
        let displayLang = normalizedLang;

        try {
          const hljs = getHljs();
          if (normalizedLang && hljs.getLanguage(normalizedLang)) {
            highlighted = hljs.highlight(text, { language: normalizedLang, ignoreIllegals: true }).value;
          } else if (text.length <= 20_000) {
            const auto = hljs.highlightAuto(text);
            highlighted = auto.value;
            if (!displayLang && auto.language) {
              displayLang = auto.language;
            }
          } else {
            highlighted = escapeHtml(text);
          }
        } catch {
          highlighted = escapeHtml(text);
        }

        const header = displayLang
          ? `<div class="code-header"><span>${escapeHtml(displayLang)}</span></div>`
          : "";

        return `<div class="code-block">${header}<pre><code class="hljs">${highlighted}</code></pre></div>`;
      },

      link({ href, title, tokens }: Tokens.Link): string {
        const text = this.parser.parseInline(tokens);
        const safe = safeHref(href ?? "");
        if (!safe) {
          return `<span class="broken-link">${text}</span>`;
        }
        const titleAttr = title ? ` title="${escapeAttribute(title)}"` : "";
        return `<a href="${escapeAttribute(safe)}"${titleAttr} target="_blank" rel="noopener noreferrer">${text}</a>`;
      },

      image({ href, title, text }: Tokens.Image): string {
        if (!options.includeImages) {
          return `<span class="image-omitted">[${de ? "Bild" : "Image"}: ${escapeHtml(text || href || "")}]</span>`;
        }
        let src = (href ?? "").trim();
        if (src.startsWith("file://")) {
          const localPath = decodeURIComponent(src.replace(/^file:\/\//, ""));
          const dataUri = readImageAsDataUri(localPath);
          if (dataUri) src = dataUri;
        } else if (isAbsolute(src) && existsSync(src)) {
          const dataUri = readImageAsDataUri(src);
          if (dataUri) src = dataUri;
        } else if (!/^https?:|^data:image\//i.test(src)) {
          return `<span class="image-omitted">[${de ? "Bild" : "Image"}: ${escapeHtml(text || src)}]</span>`;
        }
        const altAttr = escapeAttribute(text ?? "");
        const titleAttr = title ? ` title="${escapeAttribute(title)}"` : "";
        return `<figure class="inline-image"><img src="${escapeAttribute(src)}" alt="${altAttr}"${titleAttr} />${
          text ? `<figcaption>${escapeHtml(text)}</figcaption>` : ""
        }</figure>`;
      },

      table(token: Tokens.Table): string {
        const headerCells = token.header
          .map((cell, idx) => {
            const align = token.align[idx];
            const style = align ? ` style="text-align:${align}"` : "";
            return `<th${style}>${this.parser.parseInline(cell.tokens)}</th>`;
          })
          .join("");
        const bodyRows = token.rows
          .map((row) => {
            const cells = row
              .map((cell, idx) => {
                const align = token.align[idx];
                const style = align ? ` style="text-align:${align}"` : "";
                return `<td${style}>${this.parser.parseInline(cell.tokens)}</td>`;
              })
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        return `<div class="table-wrap"><table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
      },
    },
  });

  return marked;
}

export function summarizeToolCall(
  item: ToolCallTimelineItem,
  locale = "en-US",
  compact = true,
): { kindLabel: string; summary: string; detailText: string | null } {
  const detail = item.detail;
  const de = isGerman(locale);
  const mcpPrefix = item.mcp ? `${item.mcp.server}/${item.mcp.tool}` : null;
  const finishSummary = (main: string, suffix = "") =>
    compact ? formatCompactSummary(main, suffix) : `${main}${suffix}`;

  switch (detail.type) {
    case "shell": {
      const exitSuffix =
        typeof detail.exitCode === "number" ? ` (exit ${detail.exitCode})` : "";
      const summary = finishSummary(detail.command, exitSuffix);
      const detailParts: string[] = [`$ ${detail.command}`];
      if (detail.cwd) detailParts.unshift(`cwd: ${detail.cwd}`);
      if (detail.output) detailParts.push(truncateText(detail.output, MAX_DETAIL_CHARS, locale));
      return { kindLabel: "Shell", summary, detailText: detailParts.join("\n") };
    }
    case "read": {
      const range =
        detail.offset !== undefined || detail.limit !== undefined
          ? ` (${de ? "Zeile" : "line"} ${detail.offset ?? 1}${detail.limit ? `, +${detail.limit}` : ""})`
          : "";
      return {
        kindLabel: "Read",
        summary: finishSummary(detail.filePath, range),
        detailText: detail.content ? truncateText(detail.content, MAX_DETAIL_CHARS, locale) : null,
      };
    }
    case "edit": {
      const diff =
        detail.unifiedDiff ??
        (detail.oldString || detail.newString
          ? `--- old\n${detail.oldString ?? ""}\n+++ new\n${detail.newString ?? ""}`
          : null);
      return {
        kindLabel: "Edit",
        summary: finishSummary(detail.filePath),
        detailText: diff ? truncateText(diff, MAX_DETAIL_CHARS, locale) : null,
      };
    }
    case "write":
      return {
        kindLabel: "Write",
        summary: finishSummary(detail.filePath),
        detailText: detail.content ? truncateText(detail.content, MAX_DETAIL_CHARS, locale) : null,
      };
    case "search": {
      const counts =
        detail.numMatches !== undefined
          ? ` (${detail.numMatches} ${de ? "Treffer" : detail.numMatches === 1 ? "match" : "matches"})`
          : detail.numFiles !== undefined
            ? ` (${detail.numFiles} ${de ? "Dateien" : detail.numFiles === 1 ? "file" : "files"})`
            : "";
      const label = detail.toolName ? detail.toolName.toUpperCase() : "Search";
      const detailBody =
        detail.content ??
        (detail.filePaths && detail.filePaths.length > 0 ? detail.filePaths.join("\n") : null);
      return {
        kindLabel: label,
        summary: finishSummary(detail.query, counts),
        detailText: detailBody ? truncateText(detailBody, MAX_DETAIL_CHARS, locale) : null,
      };
    }
    case "fetch":
      return {
        kindLabel: "Fetch",
        summary: finishSummary(detail.url, detail.code ? ` [${detail.code}]` : ""),
        detailText: detail.result ? truncateText(detail.result, MAX_DETAIL_CHARS, locale) : null,
      };
    case "worktree_setup":
      return {
        kindLabel: "Worktree",
        summary: finishSummary(`${detail.branchName} (${detail.worktreePath})`),
        detailText: detail.log ? truncateText(detail.log, MAX_DETAIL_CHARS, locale) : null,
      };
    case "sub_agent":
      return {
        kindLabel: detail.subAgentType ? `Subagent: ${detail.subAgentType}` : "Subagent",
        summary: finishSummary(detail.description ?? item.name),
        detailText: detail.log ? truncateText(detail.log, MAX_DETAIL_CHARS, locale) : null,
      };
    case "plan":
      return {
        kindLabel: "Plan",
        summary: finishSummary(item.name || "Plan"),
        detailText: truncateText(detail.text, MAX_DETAIL_CHARS, locale),
      };
    case "plain_text":
      return {
        kindLabel: mcpPrefix ?? detail.label ?? item.name,
        summary: finishSummary(
          detail.text ? detail.text.split(/\r?\n/)[0] : item.name,
        ),
        detailText: detail.text ? truncateText(detail.text, MAX_DETAIL_CHARS, locale) : null,
      };
    case "unknown": {
      let detailStr: string | null = null;
      try {
        const serialized = JSON.stringify({ input: detail.input, output: detail.output }, null, 2);
        if (serialized && serialized !== "{}") {
          detailStr = truncateText(serialized, MAX_DETAIL_CHARS, locale);
        }
      } catch {
        detailStr = null;
      }
      return {
        kindLabel: mcpPrefix ?? item.name,
        summary: finishSummary(mcpPrefix ?? item.name),
        detailText: detailStr,
      };
    }
  }
}

function statusBadgeHtml(status: ToolCallTimelineItem["status"]): string {
  switch (status) {
    case "completed":
      return `<span class="tool-status status-ok" title="completed">✓</span>`;
    case "failed":
      return `<span class="tool-status status-err" title="failed">✗</span>`;
    case "canceled":
      return `<span class="tool-status status-warn" title="canceled">⊘</span>`;
    case "running":
      return `<span class="tool-status status-run" title="running">…</span>`;
  }
}

function renderTurnMetrics(entry: TimelineEntry, options: ExportOptions): string {
  if (!options.includeTurnMetrics || !entry.turnMetrics || entry.turnMetrics.length === 0) {
    return "";
  }
  const pills = entry.turnMetrics
    .map(
      (m) =>
        `<span class="metric-pill tone-${escapeAttribute(m.tone ?? "default")}"><span class="metric-label">${escapeHtml(m.label)}</span> <span class="metric-value">${escapeHtml(m.value)}</span></span>`,
    )
    .join("");
  return `<div class="turn-metrics">${pills}</div>`;
}

function renderPluginItem(item: Extract<AgentTimelineItem, { type: "plugin" }>, marked: Marked): string | null {
  const data = item.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const textCandidate =
      typeof record.text === "string"
        ? record.text
        : typeof record.markdown === "string"
          ? record.markdown
          : typeof record.message === "string"
            ? record.message
            : null;
    if (textCandidate && textCandidate.trim()) {
      return marked.parse(textCandidate) as string;
    }
  }
  return null;
}

function buildStyles(theme: ExportTheme, forPreview: boolean): string {
  const isDark = theme === "dark";
  const hljsCss = loadHljsCss(theme);

  const vars = isDark
    ? `
      --bg: #0f1419;
      --surface-1: #161d24;
      --surface-2: #1d2630;
      --user-bg: #172536;
      --user-border: #3b82f6;
      --assistant-border: #2a3441;
      --fg: #e6edf3;
      --fg-muted: #8b949e;
      --border: #2b3540;
      --accent: #60a5fa;
      --code-bg: #161b22;
      --code-header: #21262d;
      --quote-bg: rgba(96, 165, 250, 0.08);
      --ok: #3fb950;
      --warn: #d29922;
      --err: #f85149;
      --badge-bg: #232d38;
    `
    : `
      --bg: #ffffff;
      --surface-1: #f8fafc;
      --surface-2: #f1f5f9;
      --user-bg: #eff6ff;
      --user-border: #2563eb;
      --assistant-border: #e2e8f0;
      --fg: #0f172a;
      --fg-muted: #64748b;
      --border: #e2e8f0;
      --accent: #2563eb;
      --code-bg: #f6f8fa;
      --code-header: #eaeef2;
      --quote-bg: #f8fafc;
      --ok: #16a34a;
      --warn: #d97706;
      --err: #dc2626;
      --badge-bg: #e2e8f0;
    `;

  return `
    :root { ${vars} }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: ${forPreview ? "13.5px" : "10.5pt"};
      line-height: 1.58;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .document {
      max-width: ${forPreview ? "860px" : "100%"};
      margin: 0 auto;
      padding: ${forPreview ? "20px 24px 40px" : "0"};
    }

    .doc-header {
      background: var(--surface-1);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 20px;
      margin-bottom: 20px;
      break-inside: avoid;
    }

    .doc-title-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 10px;
    }

    .doc-title {
      margin: 0;
      font-size: 1.45em;
      font-weight: 700;
      line-height: 1.25;
      color: var(--fg);
      overflow-wrap: anywhere;
    }

    .doc-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--badge-bg);
      color: var(--fg);
      font-size: 0.78em;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .doc-meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 16px;
      font-size: 0.84em;
      color: var(--fg-muted);
    }

    .doc-meta-item {
      min-width: 0;
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    .doc-meta-path { grid-column: 1 / -1; }

    .doc-meta-item strong {
      color: var(--fg);
      font-weight: 600;
    }

    .date-divider {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 22px 0 14px;
      color: var(--fg-muted);
      font-size: 0.82em;
      font-weight: 600;
      letter-spacing: 0.02em;
      break-after: avoid;
    }

    .date-divider::before,
    .date-divider::after {
      content: "";
      flex: 1;
      height: 1px;
      background: var(--border);
    }

    .entry {
      margin-bottom: 14px;
    }

    .message-card {
      border-radius: 9px;
      padding: 12px 15px;
    }

    .message-user {
      background: var(--user-bg);
      border: 1px solid var(--border);
      border-left: 3.5px solid var(--user-border);
    }

    .message-assistant {
      background: var(--bg);
      border: 1px solid var(--assistant-border);
    }

    .message-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border);
      break-after: avoid;
    }

    .role-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8em;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .role-user {
      color: var(--user-border);
    }

    .role-assistant {
      color: var(--fg);
    }

    .timestamp {
      font-size: 0.78em;
      color: var(--fg-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .markdown-body {
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    .markdown-body > *:first-child { margin-top: 0; }
    .markdown-body > *:last-child { margin-bottom: 0; }

    .markdown-body h1,
    .markdown-body h2,
    .markdown-body h3,
    .markdown-body h4 {
      margin: 1.05em 0 0.45em;
      line-height: 1.3;
      color: var(--fg);
      break-after: avoid;
    }

    .markdown-body h1 { font-size: 1.35em; border-bottom: 1px solid var(--border); padding-bottom: 4px; }
    .markdown-body h2 { font-size: 1.2em; border-bottom: 1px solid var(--border); padding-bottom: 3px; }
    .markdown-body h3 { font-size: 1.08em; }
    .markdown-body h4 { font-size: 1em; }

    .markdown-body p {
      margin: 0.55em 0;
    }

    .markdown-body ul,
    .markdown-body ol {
      margin: 0.5em 0;
      padding-left: 1.55em;
    }

    .markdown-body li {
      margin: 0.22em 0;
    }

    .markdown-body blockquote {
      margin: 0.7em 0;
      padding: 6px 12px;
      border-left: 3px solid var(--accent);
      background: var(--quote-bg);
      border-radius: 0 6px 6px 0;
      color: var(--fg-muted);
    }

    .markdown-body hr {
      border: none;
      border-top: 1px solid var(--border);
      margin: 14px 0;
    }

    .markdown-body a {
      color: var(--accent);
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    .markdown-body code:not(.hljs) {
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
      background: var(--surface-2);
      border: 1px solid var(--border);
      padding: 1px 4px;
      border-radius: 4px;
    }

    .code-block {
      margin: 0.75em 0;
      border: 1px solid var(--border);
      border-radius: 7px;
      overflow: hidden;
      background: var(--code-bg);
    }

    .code-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 3px 10px;
      background: var(--code-header);
      border-bottom: 1px solid var(--border);
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace;
      font-size: 0.75em;
      font-weight: 600;
      color: var(--fg-muted);
      text-transform: lowercase;
      break-after: avoid;
    }

    .code-block pre {
      margin: 0;
      padding: 10px 12px;
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Monaco, Consolas, monospace;
      font-size: 0.84em;
      line-height: 1.48;
      background: transparent;
    }

    .code-block pre code.hljs {
      background: transparent;
      padding: 0;
      font-family: inherit;
    }

    .table-wrap {
      margin: 0.75em 0;
      overflow-x: auto;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9em;
    }

    th, td {
      border: 1px solid var(--border);
      padding: 6px 9px;
      text-align: left;
      vertical-align: top;
    }

    th {
      background: var(--surface-2);
      font-weight: 600;
    }

    tr:nth-child(even) td {
      background: var(--surface-1);
    }

    .genui-block { margin: 0.8em 0; }
    .genui-mount { display: none; }
    .genui-live > .genui-mount { display: block; }
    .genui-live > .genui-source { display: none; }
    /* Restores what the message styles above would change inside the components. */
    .genui-mount { overflow-wrap: normal; word-break: normal; line-height: normal; }
    /* Chrome shrinks the whole document when anything sticks out of the page. */
    .genui-mount { overflow-x: clip; }

    .mermaid-figure {
      margin: 0.9em 0;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: ${isDark ? "#131920" : "#ffffff"};
      break-inside: avoid;
      text-align: center;
    }

    .mermaid-svg-wrap {
      display: flex;
      justify-content: center;
      align-items: center;
      overflow: hidden;
    }

    .mermaid-svg-wrap svg {
      max-width: 100% !important;
      height: auto !important;
      display: block;
      margin: 0 auto;
    }

    .mermaid-error-note {
      font-size: 0.78em;
      color: var(--err);
      text-align: left;
      margin-bottom: 6px;
      font-weight: 600;
    }

    .attached-images {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 10px;
    }

    .inline-image,
    .attached-image-fig {
      margin: 8px 0;
      break-inside: avoid;
    }

    .inline-image img,
    .attached-image-fig img {
      max-width: 100%;
      max-height: 420px;
      border-radius: 6px;
      border: 1px solid var(--border);
      display: block;
    }

    .inline-image figcaption,
    .attached-image-fig figcaption {
      font-size: 0.78em;
      color: var(--fg-muted);
      margin-top: 4px;
    }

    .reasoning-block {
      background: var(--surface-1);
      border: 1px dashed var(--border);
      border-radius: 8px;
      padding: 9px 13px;
      font-size: 0.9em;
      color: var(--fg-muted);
    }

    .reasoning-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.78em;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 6px;
      break-after: avoid;
    }

    .tool-group {
      background: var(--surface-1);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 12px;
      font-size: 0.85em;
    }

    .tool-group-title {
      font-size: 0.78em;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--fg-muted);
      margin-bottom: 6px;
      break-after: avoid;
    }

    .tool-row {
      display: flex;
      align-items: baseline;
      gap: 7px;
      padding: 3px 0;
      border-top: 1px solid var(--border);
    }

    .tool-row:first-of-type {
      border-top: none;
    }

    .tool-status {
      font-weight: 700;
      flex-shrink: 0;
      width: 14px;
      text-align: center;
    }
    .status-ok { color: var(--ok); }
    .status-err { color: var(--err); }
    .status-warn { color: var(--warn); }
    .status-run { color: var(--accent); }

    .tool-kind {
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace;
      font-size: 0.85em;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--surface-2);
      color: var(--fg);
      /* Some tools use a whole sentence or command as their name. */
      flex-shrink: 0;
      max-width: 45%;
      overflow-wrap: anywhere;
    }

    .tool-summary {
      flex: 1;
      min-width: 0;
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace;
      font-size: 0.86em;
      color: var(--fg);
      overflow-wrap: anywhere;
    }

    .tool-detail-pre {
      margin: 6px 0 4px 21px;
      padding: 7px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--code-bg);
      font-family: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace;
      font-size: 0.8em;
      white-space: pre-wrap;
      word-break: break-word;
      line-height: 1.42;
    }

    .todo-card {
      background: var(--surface-1);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 14px;
      break-inside: avoid;
    }

    .todo-list {
      list-style: none;
      margin: 6px 0 0;
      padding: 0;
    }

    .todo-item {
      display: flex;
      align-items: baseline;
      gap: 7px;
      padding: 2px 0;
      font-size: 0.9em;
    }

    .todo-done {
      text-decoration: line-through;
      color: var(--fg-muted);
    }

    .system-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      border-radius: 7px;
      font-size: 0.86em;
      border: 1px solid var(--border);
      background: var(--surface-1);
      break-inside: avoid;
    }

    .banner-error {
      border-color: var(--err);
      color: var(--err);
    }

    .banner-warning {
      border-color: var(--warn);
      color: var(--warn);
    }

    .turn-metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 9px;
      padding-top: 7px;
      border-top: 1px dashed var(--border);
    }

    .metric-pill {
      display: inline-flex;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--surface-2);
      font-size: 0.74em;
      color: var(--fg-muted);
    }

    .metric-value {
      color: var(--fg);
      font-weight: 600;
    }

    .empty-state {
      text-align: center;
      padding: 36px 20px;
      color: var(--fg-muted);
      border: 1px dashed var(--border);
      border-radius: 10px;
    }

    ${hljsCss}
  `;
}

function buildMermaidBootstrapScript(
  mermaidScriptUrl: string,
  theme: ExportTheme,
  locale: string,
): string {
  const mermaidTheme = theme === "dark" ? "dark" : "default";
  const syntaxErrorLabel = isGerman(locale) ? "Mermaid-Syntaxfehler: " : "Mermaid syntax error: ";
  return `
    <script src="${escapeAttribute(mermaidScriptUrl)}"></script>
    <script>
      window.__PASEO_WAIT_READY__ = async function() {
        const nodes = Array.from(document.querySelectorAll('.mermaid-pending'));
        if (nodes.length === 0) {
          return { mermaidRendered: 0, mermaidErrors: 0 };
        }
        if (typeof mermaid === 'undefined') {
          return { mermaidRendered: 0, mermaidErrors: nodes.length };
        }
        mermaid.initialize({
          startOnLoad: false,
          theme: ${JSON.stringify(mermaidTheme)},
          securityLevel: 'loose',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif',
          flowchart: { useMaxWidth: true, htmlLabels: true },
          sequence: { useMaxWidth: true },
          gantt: { useMaxWidth: true },
          er: { useMaxWidth: true },
          class: { useMaxWidth: true },
          state: { useMaxWidth: true }
        });
        let rendered = 0;
        let errors = 0;
        const errPrefix = ${JSON.stringify(syntaxErrorLabel)};
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          const code = el.getAttribute('data-mermaid-code') || '';
          const id = 'mmd-svg-' + i + '-' + Math.random().toString(36).slice(2, 8);
          try {
            const result = await mermaid.render(id, code);
            const wrap = document.createElement('div');
            wrap.className = 'mermaid-svg-wrap';
            wrap.innerHTML = result.svg;
            el.replaceWith(wrap);
            rendered += 1;
          } catch (err) {
            errors += 1;
            const msg = err && err.message ? err.message : String(err);
            const fallback = document.createElement('div');
            fallback.innerHTML =
              '<div class="mermaid-error-note">' +
              errPrefix +
              msg.replace(/</g, '&lt;') +
              '</div><div class="code-block"><div class="code-header"><span>mermaid</span></div><pre><code class="hljs">' +
              code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') +
              '</code></pre></div>';
            el.replaceWith(fallback);
          }
        }
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        return { mermaidRendered: rendered, mermaidErrors: errors };
      };
    </script>
  `;
}

const MATH_STYLES = `
    .math-display {
      margin: 0.8em 0;
      overflow-x: auto;
      overflow-y: hidden;
      text-align: center;
      break-inside: avoid;
    }
    .math-display .katex-display { margin: 0; }
    .katex { font-size: 1.08em; }
`;

export function renderChatToHtml(
  data: ExportedChatData,
  options: ExportOptions,
  context: RenderHtmlContext = {},
): RenderedChatHtml {
  const locale = resolveLocale(options.locale);
  const de = isGerman(locale);
  const title = (options.customTitle?.trim() || data.meta.title || "Paseo Chat").trim();
  const mermaidDiagrams: MermaidDiagramSpec[] = [];
  const mathState: MathState = { used: false };
  const marked = createMarkdownRenderer({ ...options, locale }, mermaidDiagrams, context, mathState);
  const genuiBlocks: GenUiBlockSpec[] = [];
  // Like the chat, only the assistant's own messages turn ```ui and ```app fences into live UI.
  const assistantMarked = context.genui
    ? createMarkdownRenderer({ ...options, locale }, mermaidDiagrams, context, mathState, genuiBlocks)
    : marked;

  let userMessageCount = 0;
  let assistantMessageCount = 0;
  let toolCallCount = 0;

  const chunks: string[] = [];
  let lastDateKey = "";

  const maybePushDateDivider = (timestamp: string) => {
    if (!options.includeDateDividers) return;
    const key = formatDateKey(timestamp);
    if (key && key !== lastDateKey) {
      lastDateKey = key;
      const heading = formatDateHeading(timestamp, locale);
      if (heading) {
        chunks.push(`<div class="date-divider"><span>${escapeHtml(heading)}</span></div>`);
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
    const rows = pendingToolEntries
      .map((entry) => {
        const tc = entry.item as ToolCallTimelineItem;
        const { kindLabel, summary, detailText } = summarizeToolCall(tc, locale, !detailed);
        const timeHtml = options.includeTimestamps
          ? `<span class="timestamp">${escapeHtml(formatTime(entry.timestamp, locale))}</span>`
          : "";
        const errorText =
          tc.status === "failed" && tc.error
            ? typeof tc.error === "string"
              ? tc.error
              : JSON.stringify(tc.error)
            : null;
        const detailHtml =
          detailed && detailText
            ? `<pre class="tool-detail-pre">${escapeHtml(detailText)}</pre>`
            : "";
        const errorHtml = errorText
          ? `<pre class="tool-detail-pre" style="border-color:var(--err);color:var(--err)">${escapeHtml(truncateText(errorText, 1200, locale))}</pre>`
          : "";

        return `
          <div class="tool-row-wrap">
            <div class="tool-row">
              ${statusBadgeHtml(tc.status)}
              <span class="tool-kind">${escapeHtml(formatCompactSummary(kindLabel))}</span>
              <span class="tool-summary">${escapeHtml(summary)}</span>
              ${timeHtml}
            </div>
            ${detailHtml}
            ${errorHtml}
          </div>
        `;
      })
      .join("");

    const groupTitle = de
      ? pendingToolEntries.length === 1
        ? "Tool-Aufruf"
        : `${pendingToolEntries.length} Tool-Aufrufe`
      : pendingToolEntries.length === 1
        ? "Tool call"
        : `${pendingToolEntries.length} tool calls`;

    chunks.push(`
      <section class="entry">
        <div class="tool-group">
          <div class="tool-group-title">${escapeHtml(groupTitle)}</div>
          ${rows}
        </div>
      </section>
    `);
    pendingToolEntries = [];
  };

  const pushAssistantCard = (entry: TimelineEntry, bodyHtml: string) => {
    maybePushDateDivider(entry.timestamp);
    const timeHtml = options.includeTimestamps
      ? `<time class="timestamp" datetime="${escapeAttribute(entry.timestamp)}">${escapeHtml(formatTime(entry.timestamp, locale))}</time>`
      : "";
    const assistantLabel = formatProviderName(entry.provider || data.meta.provider);

    chunks.push(`
          <article class="entry">
            <div class="message-card message-assistant">
              <div class="message-header">
                <span class="role-badge role-assistant">${escapeHtml(assistantLabel)}</span>
                ${timeHtml}
              </div>
              <div class="markdown-body">${bodyHtml}</div>
              ${renderTurnMetrics(entry, options)}
            </div>
          </article>
        `);
  };

  // render_ui also adds its card to the chat as plugin items. The call is only drawn when those are missing.
  const shownSpecs = new Set(
    data.entries.flatMap(({ item }) => {
      const block = item.type === "plugin" ? readGenUiItem(item) : null;
      return block?.kind === "block" ? [block.code] : [];
    }),
  );

  for (const entry of data.entries) {
    const item = entry.item;

    if (item.type === "tool_call") {
      toolCallCount += 1;
      const ui = context.genui ? readRenderUiCall(item) : null;
      if (ui) {
        if (!shownSpecs.has(ui.spec)) {
          flushTools();
          pushAssistantCard(entry, `${marked.parse(ui.answer) as string}${renderGenUiBlock("ui", ui.spec, genuiBlocks)}`);
        }
        continue;
      }
      if (options.includeToolCalls !== "none") {
        maybePushDateDivider(entry.timestamp);
        pendingToolEntries.push(entry);
      }
      continue;
    }

    flushTools();

    const timeHtml = options.includeTimestamps
      ? `<time class="timestamp" datetime="${escapeAttribute(entry.timestamp)}">${escapeHtml(formatTime(entry.timestamp, locale))}</time>`
      : "";

    switch (item.type) {
      case "user_message": {
        userMessageCount += 1;
        maybePushDateDivider(entry.timestamp);
        const bodyHtml = marked.parse(item.text || "") as string;

        let imagesHtml = "";
        if (options.includeImages && item.images && item.images.length > 0) {
          const figs = item.images
            .map((img) => {
              const dataUri = readImageAsDataUri(img.path, img.mimeType);
              if (!dataUri) {
                return `<span class="image-omitted">[${escapeHtml(img.fileName)}]</span>`;
              }
              return `<figure class="attached-image-fig"><img src="${escapeAttribute(dataUri)}" alt="${escapeAttribute(img.fileName)}" /><figcaption>${escapeHtml(img.fileName)}</figcaption></figure>`;
            })
            .join("");
          imagesHtml = `<div class="attached-images">${figs}</div>`;
        }

        chunks.push(`
          <article class="entry">
            <div class="message-card message-user">
              <div class="message-header">
                <span class="role-badge role-user">${de ? "Du" : "You"}</span>
                ${timeHtml}
              </div>
              <div class="markdown-body">${bodyHtml}</div>
              ${imagesHtml}
            </div>
          </article>
        `);
        break;
      }

      case "assistant_message": {
        assistantMessageCount += 1;
        pushAssistantCard(entry, assistantMarked.parse(item.text || "") as string);
        break;
      }

      case "reasoning": {
        if (!options.includeReasoning || !item.text.trim()) break;
        maybePushDateDivider(entry.timestamp);
        const bodyHtml = marked.parse(item.text) as string;
        chunks.push(`
          <section class="entry">
            <div class="reasoning-block">
              <div class="reasoning-header">
                <span>${de ? "Gedankengang" : "Reasoning"}</span>
                ${timeHtml}
              </div>
              <div class="markdown-body">${bodyHtml}</div>
            </div>
          </section>
        `);
        break;
      }

      case "todo": {
        if (!options.includeSystemEvents || item.items.length === 0) break;
        maybePushDateDivider(entry.timestamp);
        const rows = item.items
          .map((task) => {
            const done = task.completed || task.status === "completed";
            const inProg = task.status === "in_progress";
            const icon = done ? "☑" : inProg ? "◐" : "☐";
            return `<li class="todo-item"><span class="${done ? "status-ok" : ""}">${icon}</span><span class="${done ? "todo-done" : ""}">${escapeHtml(task.text)}</span></li>`;
          })
          .join("");
        chunks.push(`
          <section class="entry">
            <div class="todo-card">
              <div class="message-header" style="margin-bottom:4px;padding-bottom:4px;">
                <span class="role-badge">${de ? "Aufgabenliste" : "Tasks"}</span>
                ${timeHtml}
              </div>
              <ul class="todo-list">${rows}</ul>
            </div>
          </section>
        `);
        break;
      }

      case "error": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        chunks.push(`
          <section class="entry">
            <div class="system-banner banner-error">
              <span><strong>${de ? "Fehler" : "Error"}:</strong> ${escapeHtml(item.message)}</span>
              ${timeHtml}
            </div>
          </section>
        `);
        break;
      }

      case "notification": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        const cls =
          item.level === "error"
            ? "banner-error"
            : item.level === "warning"
              ? "banner-warning"
              : "";
        chunks.push(`
          <section class="entry">
            <div class="system-banner ${cls}">
              <span>${escapeHtml(item.message)}</span>
              ${timeHtml}
            </div>
          </section>
        `);
        break;
      }

      case "compaction": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        const label = de
          ? `Kontext komprimiert${item.preTokens ? ` (${item.preTokens.toLocaleString(locale)} Tokens)` : ""}`
          : `Context compacted${item.preTokens ? ` (${item.preTokens.toLocaleString(locale)} tokens)` : ""}`;
        chunks.push(`
          <section class="entry">
            <div class="system-banner">
              <span>${escapeHtml(label)}</span>
              ${timeHtml}
            </div>
          </section>
        `);
        break;
      }

      case "provider_switch": {
        if (!options.includeSystemEvents) break;
        maybePushDateDivider(entry.timestamp);
        const from = `${formatProviderName(item.fromProvider)}${item.fromModel ? ` (${item.fromModel})` : ""}`;
        const to = `${formatProviderName(item.toProvider)}${item.toModel ? ` (${item.toModel})` : ""}`;
        const label = de ? `Provider gewechselt: ${from} → ${to}` : `Switched provider: ${from} → ${to}`;
        chunks.push(`
          <section class="entry">
            <div class="system-banner">
              <span>${escapeHtml(label)}</span>
              ${timeHtml}
            </div>
          </section>
        `);
        break;
      }

      case "plugin": {
        const ui = context.genui ? readGenUiItem(item) : null;
        if (ui) {
          pushAssistantCard(
            entry,
            ui.kind === "text" ? (marked.parse(ui.text) as string) : renderGenUiBlock(ui.language, ui.code, genuiBlocks),
          );
          break;
        }
        if (!options.includeSystemEvents) break;
        const rendered = renderPluginItem(item, marked);
        if (!rendered) break;
        maybePushDateDivider(entry.timestamp);
        chunks.push(`
          <section class="entry">
            <div class="message-card message-assistant">
              <div class="message-header">
                <span class="role-badge">${escapeHtml(item.pluginId)} · ${escapeHtml(item.kind)}</span>
                ${timeHtml}
              </div>
              <div class="markdown-body">${rendered}</div>
            </div>
          </section>
        `);
        break;
      }
    }
  }

  flushTools();

  const messageCount = userMessageCount + assistantMessageCount;

  const headerHtml = options.includeHeader
    ? `
      <header class="doc-header">
        <div class="doc-title-row">
          <h1 class="doc-title">${escapeHtml(title)}</h1>
          <span class="doc-badge">${escapeHtml(formatProviderName(data.meta.provider))}${
            data.meta.model ? ` · ${escapeHtml(data.meta.model)}` : ""
          }</span>
        </div>
        <div class="doc-meta-grid">
          ${
            data.meta.workspaceName
              ? `<div class="doc-meta-item"><strong>${de ? "Workspace" : "Workspace"}:</strong> ${escapeHtml(data.meta.workspaceName)}</div>`
              : ""
          }
          <div class="doc-meta-item"><strong>${de ? "Nachrichten" : "Messages"}:</strong> ${messageCount} (${userMessageCount} ${de ? "Du" : "You"} / ${assistantMessageCount} ${de ? "Antworten" : "Replies"})</div>
          ${
            data.meta.firstTimestamp
              ? `<div class="doc-meta-item"><strong>${de ? "Zeitraum" : "Timeframe"}:</strong> ${escapeHtml(formatDateTime(data.meta.firstTimestamp, locale))}${
                  data.meta.lastTimestamp && data.meta.lastTimestamp !== data.meta.firstTimestamp
                    ? ` – ${escapeHtml(formatDateTime(data.meta.lastTimestamp, locale))}`
                    : ""
                }</div>`
              : ""
          }
          <div class="doc-meta-item"><strong>${de ? "Exportiert" : "Exported"}:</strong> ${escapeHtml(formatDateTime(data.meta.exportedAt, locale))}</div>
          ${
            data.meta.cwd
              ? `<div class="doc-meta-item doc-meta-path"><strong>${de ? "Pfad" : "Path"}:</strong> ${escapeHtml(data.meta.cwd)}</div>`
              : ""
          }
        </div>
      </header>
    `
    : "";

  const bodyContent =
    chunks.length > 0
      ? chunks.join("\n")
      : `<div class="empty-state">${de ? "Dieser Chat enthält noch keine Nachrichten." : "This chat has no messages yet."}</div>`;

  const mermaidScript =
    context.mermaidScriptUrl && mermaidDiagrams.length > 0
      ? buildMermaidBootstrapScript(context.mermaidScriptUrl, options.theme, locale)
      : `<script>window.__PASEO_WAIT_READY__ = async () => ({ mermaidRendered: 0, mermaidErrors: 0 });</script>`;

  const genuiScript =
    context.genui && genuiBlocks.length > 0
      ? `<script type="application/json" id="genui-data">${JSON.stringify({
          agentId: data.meta.agentId,
          token: context.genui.token,
          theme: genUiTheme(options.theme),
          blocks: genuiBlocks,
        }).replace(/</g, "\\u003c")}</script><script src="${escapeAttribute(context.genui.scriptUrl)}"></script>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="${escapeAttribute(locale)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${buildStyles(options.theme, Boolean(context.forPreview))}</style>
  ${mathState.used ? `<style>${loadKatexCss()}${MATH_STYLES}</style>` : ""}
</head>
<body>
  <main class="document">
    ${headerHtml}
    ${bodyContent}
  </main>
  ${context.forPreview ? "" : `${mermaidScript}${genuiScript}`}
</body>
</html>`;

  return {
    html,
    title,
    messageCount,
    userMessageCount,
    assistantMessageCount,
    toolCallCount,
    mermaidDiagrams,
    genuiBlocks,
  };
}
