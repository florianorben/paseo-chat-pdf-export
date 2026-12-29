import assert from "node:assert/strict";
import test from "node:test";
import { ExportOptionsSchema } from "../shared/contracts";
import { renderChatToHtml } from "../server/html-renderer";
import { resolvePluginAsset } from "../server/resolve-pkg";
import type { ExportedChatData } from "../server/timeline";

function chatWith(text: string): ExportedChatData {
  const ts = "2026-12-17T10:00:00.000Z";
  return {
    meta: {
      agentId: "agent_math",
      title: "Math",
      provider: "claude",
      model: "m",
      cwd: "/tmp",
      workspaceId: "ws",
      workspaceName: "ws",
      createdAt: ts,
      firstTimestamp: ts,
      lastTimestamp: ts,
      exportedAt: ts,
    },
    entries: [
      {
        provider: "claude",
        timestamp: ts,
        seqStart: 1,
        seqEnd: 1,
        sourceSeqRanges: [{ startSeq: 1, endSeq: 1 }],
        collapsed: [],
        item: { type: "assistant_message", text },
      },
    ],
  } as ExportedChatData;
}

const options = ExportOptionsSchema.parse({ locale: "de-DE" });

function body(html: string): string {
  return html.slice(html.indexOf("<main"));
}

test("renders inline and display LaTeX with KaTeX and inlines fonts", () => {
  const { html } = renderChatToHtml(
    chatWith(
      [
        "Euler: $e^{i\\pi} + 1 = 0$ und \\(a^2+b^2=c^2\\).",
        "",
        "$$",
        "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
        "$$",
        "",
        "\\[ \\sum_{k=1}^n k = \\frac{n(n+1)}{2} \\]",
        "",
        "```math",
        "\\sqrt{2}",
        "```",
      ].join("\n"),
    ),
    options,
  );
  const b = body(html);
  assert.equal((b.match(/class="math-inline"/g) ?? []).length, 2);
  assert.equal((b.match(/class="math-display"/g) ?? []).length, 3);
  assert.ok(!b.includes("$$"), "no raw $$ left");
  assert.ok(html.includes("data:font/woff2;base64,"), "KaTeX fonts inlined");
});

test("leaves prices, shell variables and invalid TeX as plain text", () => {
  const { html } = renderChatToHtml(
    chatWith("Kostet 5$ und 10$. Oder $5 bis $10. Variablen `$HOME` bleiben. $\\notacommand{$ bleibt."),
    options,
  );
  const b = body(html);
  assert.ok(!b.includes("katex"), "no math rendered");
  assert.ok(b.includes("Kostet 5$ und 10$"));
  assert.ok(!html.includes("data:font/woff2"), "KaTeX CSS only when math is used");
});

test("```latex full documents stay highlighted source code", () => {
  const { html } = renderChatToHtml(
    chatWith("```latex\n\\documentclass{article}\n\\begin{document}\nHallo\n\\end{document}\n```"),
    options,
  );
  assert.ok(body(html).includes("code-block"));
  assert.ok(!body(html).includes("math-display"));
});

test("plugin assets resolve (mermaid, katex css, highlight.js css)", () => {
  assert.ok(resolvePluginAsset("mermaid/dist/mermaid.min.js"));
  assert.ok(resolvePluginAsset("katex/dist/katex.min.css"));
  assert.ok(resolvePluginAsset("highlight.js/styles/github.min.css"));
});

test("renderMath=false leaves formulas as plain text", () => {
  const { html } = renderChatToHtml(
    chatWith("Euler: $e^{i\\pi} + 1 = 0$\n\n```math\n\\sqrt{2}\n```"),
    ExportOptionsSchema.parse({ locale: "de-DE", renderMath: false }),
  );
  const b = body(html);
  assert.ok(!b.includes("katex"));
  assert.ok(b.includes("$e^{i\\pi} + 1 = 0$"));
  assert.ok(!html.includes("data:font/woff2"));
});
