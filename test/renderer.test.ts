import assert from "node:assert/strict";
import test from "node:test";
import type { ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import { ExportOptionsSchema } from "../shared/contracts";
import {
  formatCompactSummary,
  MAX_COMPACT_SUMMARY_CHARS,
  renderChatToHtml,
  resolveLocale,
  summarizeToolCall,
} from "../server/html-renderer";
import { sanitizeFileName } from "../server/pdf-generator";
import { buildSuggestedFileName, type ExportedChatData } from "../server/timeline";

function makeRichChat(): ExportedChatData {
  return {
    meta: {
      agentId: "agent_test_123",
      title: "Architecture & Mermaid Overview",
      provider: "claude",
      model: "claude-opus-4",
      cwd: "/Users/test/project",
      workspaceId: "ws_1",
      workspaceName: "Demo Workspace",
      createdAt: "2026-12-16T18:10:00.000Z",
      firstTimestamp: "2026-12-16T18:10:00.000Z",
      lastTimestamp: "2026-12-17T09:15:30.000Z",
      exportedAt: "2026-12-17T20:30:00.000Z",
    },
    entries: [
      {
        provider: "claude",
        timestamp: "2026-12-16T18:10:00.000Z",
        seqStart: 1,
        seqEnd: 1,
        sourceSeqRanges: [{ startSeq: 1, endSeq: 1 }],
        collapsed: [],
        item: {
          type: "user_message",
          text: [
            "Explain the **architecture** with a [valid link](https://paseo.sh) and an [unsafe link](javascript:alert(1)).",
            "",
            "Raw HTML test: `<script>alert(1)</script>` and <b>inline</b>.",
          ].join("\n"),
        },
      },
      {
        provider: "claude",
        timestamp: "2026-12-16T18:10:12.000Z",
        seqStart: 2,
        seqEnd: 2,
        sourceSeqRanges: [{ startSeq: 2, endSeq: 2 }],
        collapsed: [],
        item: {
          type: "reasoning",
          text: "First check the repository structure, then draw a diagram.",
        },
      },
      {
        provider: "claude",
        timestamp: "2026-12-16T18:10:15.000Z",
        seqStart: 3,
        seqEnd: 3,
        sourceSeqRanges: [{ startSeq: 3, endSeq: 3 }],
        collapsed: [],
        item: {
          type: "tool_call",
          callId: "call_1",
          name: "Bash",
          status: "completed",
          error: null,
          detail: {
            type: "shell",
            command: `cd /Users/test/project && node -e "${"console.log('very long command'); ".repeat(12)}"`,
            exitCode: 0,
            output: "Done in 1.2s",
          },
        },
      },
      {
        provider: "claude",
        timestamp: "2026-12-16T18:10:20.000Z",
        seqStart: 4,
        seqEnd: 4,
        sourceSeqRanges: [{ startSeq: 4, endSeq: 4 }],
        collapsed: [],
        item: {
          type: "tool_call",
          callId: "call_2",
          name: "Bash",
          status: "failed",
          error: "Command exited with code 2",
          detail: {
            type: "shell",
            command: "npm run lint",
            exitCode: 2,
          },
        },
      },
      {
        provider: "claude",
        timestamp: "2026-12-16T18:10:25.000Z",
        seqStart: 5,
        seqEnd: 5,
        sourceSeqRanges: [{ startSeq: 5, endSeq: 5 }],
        collapsed: [],
        item: {
          type: "todo",
          items: [
            { text: "Write renderer", completed: true, status: "completed" },
            { text: "Add unit tests", completed: false, status: "in_progress" },
          ],
        },
      },
      {
        provider: "claude",
        timestamp: "2026-12-17T09:15:00.000Z",
        seqStart: 6,
        seqEnd: 6,
        sourceSeqRanges: [{ startSeq: 6, endSeq: 6 }],
        collapsed: [],
        item: {
          type: "provider_switch",
          fromProvider: "claude",
          toProvider: "codex",
          fromModel: "claude-opus-4",
          toModel: "gpt-5",
          context: { includedItems: 5, truncated: false, charCount: 400, budgetChars: 10000 },
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-17T09:15:05.000Z",
        seqStart: 7,
        seqEnd: 7,
        sourceSeqRanges: [{ startSeq: 7, endSeq: 7 }],
        collapsed: [],
        item: {
          type: "compaction",
          status: "completed",
          preTokens: 48000,
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-17T09:15:10.000Z",
        seqStart: 8,
        seqEnd: 8,
        sourceSeqRanges: [{ startSeq: 8, endSeq: 8 }],
        collapsed: [],
        item: {
          type: "notification",
          level: "warning",
          message: "Rate limit approaching",
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-17T09:15:15.000Z",
        seqStart: 9,
        seqEnd: 9,
        sourceSeqRanges: [{ startSeq: 9, endSeq: 9 }],
        collapsed: [],
        item: {
          type: "error",
          message: "Temporary network timeout",
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-17T09:15:20.000Z",
        seqStart: 10,
        seqEnd: 10,
        sourceSeqRanges: [{ startSeq: 10, endSeq: 10 }],
        collapsed: [],
        item: {
          type: "plugin",
          id: "plug_1",
          pluginId: "user-markdown",
          kind: "user_markdown",
          version: 1,
          data: { text: "Plugin rendered **markdown** note." },
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-17T09:15:30.000Z",
        seqStart: 11,
        seqEnd: 11,
        sourceSeqRanges: [{ startSeq: 11, endSeq: 11 }],
        collapsed: [],
        turnMetrics: [
          { label: "Duration", value: "4.2s" },
          { label: "Tokens", value: "1.4k" },
        ],
        item: {
          type: "assistant_message",
          text: [
            "## Architecture",
            "",
            "| Component | Role |",
            "| :--- | ---: |",
            "| Client | UI & live preview |",
            "| Server | Markdown, Mermaid & PDF |",
            "",
            "```typescript",
            "export const answer: number = 42;",
            "```",
            "",
            "```mermaid",
            "flowchart LR",
            "  A[Timeline] --> B[PDF]",
            "```",
          ].join("\n"),
        },
      },
    ],
  };
}

test("buildSuggestedFileName handles German umlauts, symbols, and empty titles", () => {
  const fixedDate = new Date(2026, 11, 17, 21, 5);
  assert.equal(
    buildSuggestedFileName("Übersicht: Äpfel & Öl / Straße?", fixedDate),
    "2026-12-17_21-05_uebersicht-aepfel-oel-strasse.pdf",
  );
  assert.equal(buildSuggestedFileName("   ", fixedDate), "2026-12-17_21-05_paseo-chat.pdf");
  assert.equal(sanitizeFileName("../../evil:name"), "evil_name.pdf");
  assert.equal(sanitizeFileName("report.PDF"), "report.PDF");
});

test("resolveLocale falls back cleanly for auto and invalid tags", () => {
  assert.equal(resolveLocale("auto"), "en-US");
  assert.equal(resolveLocale(""), "en-US");
  assert.equal(resolveLocale("not_a_real_locale_!!!"), "en-US");
  assert.equal(resolveLocale("de-DE"), "de-DE");
  assert.equal(resolveLocale("en-GB"), "en-GB");
});

test("formatCompactSummary collapses whitespace and preserves suffix within budget", () => {
  const short = formatCompactSummary("npm   run\n  typecheck", " (exit 0)");
  assert.equal(short, "npm run typecheck (exit 0)");

  const longCmd = "echo " + "abcdefghij".repeat(30);
  const compact = formatCompactSummary(longCmd, " (exit 0)");
  assert.ok(compact.length <= MAX_COMPACT_SUMMARY_CHARS, `Got length ${compact.length}`);
  assert.ok(compact.endsWith("… (exit 0)"), `Expected preserved exit suffix, got: ${compact}`);
});

test("summarizeToolCall truncates long commands in compact mode and keeps full detail in detailed mode", () => {
  const hugeCommand = `node -e "${"console.log('hello'); ".repeat(20)}"`;
  const shellTool: ToolCallTimelineItem = {
    type: "tool_call",
    callId: "c1",
    name: "Bash",
    status: "completed",
    error: null,
    detail: {
      type: "shell",
      command: hugeCommand,
      exitCode: 0,
      output: "ok",
    },
  };

  const compact = summarizeToolCall(shellTool, "en-US", true);
  assert.equal(compact.kindLabel, "Shell");
  assert.ok(compact.summary.length <= MAX_COMPACT_SUMMARY_CHARS);
  assert.ok(compact.summary.endsWith("… (exit 0)"));

  const detailed = summarizeToolCall(shellTool, "en-US", false);
  assert.ok(detailed.summary.includes(hugeCommand));
  assert.ok(detailed.detailText?.includes("$ " + hugeCommand));

  const readTool: ToolCallTimelineItem = {
    type: "tool_call",
    callId: "c2",
    name: "Read",
    status: "completed",
    error: null,
    detail: { type: "read", filePath: "/repo/src/app.ts", offset: 10, limit: 50 },
  };
  assert.equal(summarizeToolCall(readTool, "en-US", true).summary, "/repo/src/app.ts (line 10, +50)");
  assert.equal(summarizeToolCall(readTool, "de-DE", true).summary, "/repo/src/app.ts (Zeile 10, +50)");

  const searchTool: ToolCallTimelineItem = {
    type: "tool_call",
    callId: "c3",
    name: "Grep",
    status: "completed",
    error: null,
    detail: { type: "search", toolName: "grep", query: "timeline", numMatches: 3 },
  };
  assert.equal(summarizeToolCall(searchTool, "en-US", true).summary, "timeline (3 matches)");
  assert.equal(summarizeToolCall(searchTool, "de-DE", true).summary, "timeline (3 Treffer)");

  const mcpTool: ToolCallTimelineItem = {
    type: "tool_call",
    callId: "c4",
    name: "mcp_paseo_progress",
    mcp: { server: "paseo", tool: "progress_show" },
    status: "completed",
    error: null,
    detail: { type: "unknown", input: { id: 1 }, output: { ok: true } },
  };
  assert.equal(summarizeToolCall(mcpTool, "en-US", true).kindLabel, "paseo/progress_show");
});

test("renderChatToHtml supports English and German localization, security escaping, and all item types", () => {
  const chat = makeRichChat();

  const enResult = renderChatToHtml(
    chat,
    ExportOptionsSchema.parse({
      locale: "en-US",
      theme: "light",
      includeTimestamps: true,
      includeDateDividers: true,
      includeToolCalls: "compact",
      includeReasoning: true,
      includeTurnMetrics: true,
      includeSystemEvents: true,
    }),
    { forPreview: true },
  );

  assert.equal(enResult.userMessageCount, 1);
  assert.equal(enResult.assistantMessageCount, 1);
  assert.equal(enResult.messageCount, 2);
  assert.equal(enResult.toolCallCount, 2);
  assert.equal(enResult.mermaidDiagrams.length, 1);

  // Security: unsafe javascript: link and raw HTML must not survive unescaped
  assert.ok(!enResult.html.includes("javascript:alert(1)"));
  assert.ok(enResult.html.includes('href="https://paseo.sh"'));
  assert.ok(!enResult.html.includes("<script>alert(1)</script>"));
  assert.ok(enResult.html.includes("&lt;b&gt;inline&lt;/b&gt;"));

  // English labels
  assert.ok(enResult.html.includes(">You<"));
  assert.ok(enResult.html.includes("Reasoning"));
  assert.ok(enResult.html.includes("2 tool calls"));
  assert.ok(enResult.html.includes("Tasks"));
  assert.ok(enResult.html.includes("Switched provider:"));
  assert.ok(enResult.html.includes("Context compacted"));
  assert.ok(enResult.html.includes("Rate limit approaching"));
  assert.ok(enResult.html.includes("Temporary network timeout"));
  assert.ok(enResult.html.includes("Plugin rendered <strong>markdown</strong> note."));
  assert.ok(enResult.html.includes("hljs-keyword"));
  assert.ok(enResult.html.includes("4.2s"));
  // Compact shell command was truncated and kept exit code
  assert.ok(enResult.html.includes("… (exit 0)"));

  // German labels
  const deResult = renderChatToHtml(
    chat,
    ExportOptionsSchema.parse({
      locale: "de-DE",
      theme: "dark",
      includeToolCalls: "compact",
      includeReasoning: true,
      includeSystemEvents: true,
    }),
    { forPreview: true },
  );
  assert.ok(deResult.html.includes(">Du<"));
  assert.ok(deResult.html.includes("Gedankengang"));
  assert.ok(deResult.html.includes("2 Tool-Aufrufe"));
  assert.ok(deResult.html.includes("Aufgabenliste"));
  assert.ok(deResult.html.includes("Provider gewechselt:"));
  assert.ok(deResult.html.includes("Kontext komprimiert"));
  assert.ok(deResult.html.includes("--bg: #0f1419;"));
});

test("renderChatToHtml respects option toggles and pre-rendered Mermaid SVGs", () => {
  const chat = makeRichChat();
  const baseOpts = ExportOptionsSchema.parse({
    locale: "en-US",
    includeHeader: false,
    includeTimestamps: false,
    includeDateDividers: false,
    includeToolCalls: "none",
    includeReasoning: false,
    includeTurnMetrics: false,
    includeSystemEvents: false,
  });

  const firstPass = renderChatToHtml(chat, baseOpts, { forPreview: true });
  assert.ok(!firstPass.html.includes('class="doc-header"'));
  assert.ok(!firstPass.html.includes('class="date-divider"'));
  assert.ok(!firstPass.html.includes('class="tool-group"'));
  assert.ok(!firstPass.html.includes('class="reasoning-block"'));
  assert.ok(!firstPass.html.includes('class="turn-metrics"'));
  assert.ok(!firstPass.html.includes('class="timestamp"'));

  const hash = firstPass.mermaidDiagrams[0].hash;
  const withSvg = renderChatToHtml(chat, baseOpts, {
    forPreview: true,
    preRenderedMermaidSvgs: new Map([[hash, '<svg data-test="ok"></svg>']]),
  });
  assert.ok(withSvg.html.includes('<svg data-test="ok"></svg>'));
});

test("renderChatToHtml renders an empty state when chat has no entries", () => {
  const emptyChat: ExportedChatData = {
    meta: {
      agentId: "empty_1",
      title: "Empty Chat",
      provider: "antigravity",
      model: null,
      cwd: null,
      workspaceId: null,
      workspaceName: null,
      createdAt: null,
      firstTimestamp: null,
      lastTimestamp: null,
      exportedAt: "2026-12-17T20:30:00.000Z",
    },
    entries: [],
  };

  const enEmpty = renderChatToHtml(emptyChat, ExportOptionsSchema.parse({ locale: "en-US" }));
  assert.ok(enEmpty.html.includes("This chat has no messages yet."));

  const deEmpty = renderChatToHtml(emptyChat, ExportOptionsSchema.parse({ locale: "de-DE" }));
  assert.ok(deEmpty.html.includes("Dieser Chat enthält noch keine Nachrichten."));
});
