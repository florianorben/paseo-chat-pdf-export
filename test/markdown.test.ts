import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ExportOptionsSchema } from "../shared/contracts";
import { renderChatToMarkdown } from "../server/markdown-renderer";
import { allocateUniqueFilePath, sanitizeFileName } from "../server/pdf-generator";
import { buildSuggestedFileName, type ExportedChatData } from "../server/timeline";

function makeSampleChat(): ExportedChatData {
  return {
    meta: {
      agentId: "agent_md_1",
      title: "Architecture & Pricing Review",
      provider: "codex",
      model: "gpt-6.3-astra",
      cwd: "/Users/test/workspace/demo",
      workspaceId: "ws_1",
      workspaceName: "Demo Workspace",
      createdAt: "2026-12-20T10:00:00.000Z",
      firstTimestamp: "2026-12-20T10:00:00.000Z",
      lastTimestamp: "2026-12-20T10:05:00.000Z",
      exportedAt: "2026-12-20T10:10:00.000Z",
    },
    entries: [
      {
        provider: "codex",
        timestamp: "2026-12-20T10:00:00.000Z",
        seqStart: 1,
        seqEnd: 1,
        sourceSeqRanges: [{ startSeq: 1, endSeq: 1 }],
        collapsed: [],
        item: {
          type: "user_message",
          text: "Bitte pruefe die Formel $a^2 + b^2 = c^2$ und das Diagramm.",
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-20T10:01:00.000Z",
        seqStart: 2,
        seqEnd: 2,
        sourceSeqRanges: [{ startSeq: 2, endSeq: 2 }],
        collapsed: [],
        item: {
          type: "reasoning",
          text: "Checking the implementation details first.",
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-20T10:02:00.000Z",
        seqStart: 3,
        seqEnd: 3,
        sourceSeqRanges: [{ startSeq: 3, endSeq: 3 }],
        collapsed: [],
        item: {
          type: "tool_call",
          callId: "c1",
          name: "shell",
          status: "completed",
          error: null,
          detail: {
            type: "shell",
            command: "npm test",
            output: "21 passed",
            exitCode: 0,
          },
        },
      },
      {
        provider: "codex",
        timestamp: "2026-12-20T10:05:00.000Z",
        seqStart: 4,
        seqEnd: 4,
        sourceSeqRanges: [{ startSeq: 4, endSeq: 4 }],
        collapsed: [],
        turnMetrics: [{ label: "Duration", value: "2.1s" }],
        item: {
          type: "assistant_message",
          text: "Alles sieht gut aus:\n\n```mermaid\nflowchart LR\n  A --> B\n```",
        },
      },
    ],
  };
}

test("renderChatToMarkdown renders header, messages, mermaid/latex verbatim, tools, and metrics", () => {
  const chat = makeSampleChat();
  const options = ExportOptionsSchema.parse({
    locale: "de-DE",
    includeHeader: true,
    includeTimestamps: true,
    includeDateDividers: true,
    includeToolCalls: "detailed",
    includeReasoning: true,
    includeTurnMetrics: true,
  });

  const result = renderChatToMarkdown(chat, options);
  assert.equal(result.messageCount, 2);
  assert.equal(result.userMessageCount, 1);
  assert.equal(result.assistantMessageCount, 1);
  assert.equal(result.toolCallCount, 1);

  assert.match(result.markdown, /^# Architecture & Pricing Review/m);
  assert.match(result.markdown, /\*\*Workspace:\*\* Demo Workspace/);
  assert.match(result.markdown, /\*\*Pfad:\*\* `\/Users\/test\/workspace\/demo`/);
  assert.match(result.markdown, /### Du · /);
  assert.match(result.markdown, /\$a\^2 \+ b\^2 = c\^2\$/);
  assert.match(result.markdown, /<summary>Gedankengang · /);
  assert.match(result.markdown, /<summary>Tool-Aufruf<\/summary>/);
  assert.match(result.markdown, /21 passed/);
  assert.match(result.markdown, /```mermaid\nflowchart LR\n  A --> B\n```/);
  assert.match(result.markdown, /\*Duration: \*\*2\.1s\*\*\*/);
});

test("renderChatToMarkdown respects disabled options and empty chats", () => {
  const chat = makeSampleChat();
  const minimal = renderChatToMarkdown(
    chat,
    ExportOptionsSchema.parse({
      locale: "en-US",
      includeHeader: false,
      includeTimestamps: false,
      includeDateDividers: false,
      includeToolCalls: "none",
      includeReasoning: false,
      includeTurnMetrics: false,
    }),
  );

  assert.doesNotMatch(minimal.markdown, /^# Architecture/m);
  assert.doesNotMatch(minimal.markdown, /Tool call/);
  assert.doesNotMatch(minimal.markdown, /Reasoning/);
  assert.doesNotMatch(minimal.markdown, /Duration:/);
  assert.match(minimal.markdown, /^### You$/m);
  assert.match(minimal.markdown, /^### Codex$/m);

  const empty = renderChatToMarkdown(
    { ...chat, entries: [] },
    ExportOptionsSchema.parse({ locale: "en-US", includeHeader: false }),
  );
  assert.match(empty.markdown, /This chat has no messages yet/);
});

test("Markdown file naming and unique path allocation use .md extension", () => {
  const suggested = buildSuggestedFileName("Umlaut Test äöü", new Date(2026, 11, 20, 20, 25), ".md");
  assert.equal(suggested, "2026-12-20_20-25_umlaut-test-aeoeue.md");
  assert.equal(sanitizeFileName("chat-export", ".md"), "chat-export.md");

  const dir = mkdtempSync(join(tmpdir(), "paseo-md-test-"));
  try {
    const first = allocateUniqueFilePath(dir, suggested, ".md");
    assert.ok(first.endsWith(".md"));
    writeFileSync(first, "# test\n", "utf8");
    const second = allocateUniqueFilePath(dir, suggested, ".md");
    assert.ok(second.endsWith("-2.md"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
