import assert from "node:assert/strict";
import test from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { createGenUiBridge, findGenUiInstall } from "../server/genui";
import { renderChatToHtml } from "../server/html-renderer";
import { detectBrowserPath, generatePdfBuffer, GENUI_SCRIPT_FILE } from "../server/pdf-generator";
import type { ExportedChatData } from "../server/timeline";
import { ExportOptionsSchema } from "../shared/contracts";

const options = ExportOptionsSchema.parse({ locale: "en-US" });
const genui = { scriptUrl: GENUI_SCRIPT_FILE, token: "secret" };
const spec = 'Card("Seats", [Metric("Total", "$290")])';
const fence = "```ui\n" + spec + "\n```";

function chat(items: unknown[]): ExportedChatData {
  return {
    meta: {
      agentId: "agent_ui", title: "UI", provider: "claude", model: null, cwd: null, workspaceId: null, workspaceName: null,
      createdAt: null, firstTimestamp: null, lastTimestamp: null, exportedAt: "2026-12-26T10:00:00.000Z",
    },
    entries: items.map((item, i) => ({
      provider: "claude", timestamp: "2026-12-26T10:00:00.000Z", seqStart: i + 1, seqEnd: i + 1,
      sourceSeqRanges: [], collapsed: [], item,
    })) as unknown as ExportedChatData["entries"],
  };
}

const renderCall = {
  type: "tool_call", callId: "c1", name: "mcp__paseo__render_ui", status: "completed", error: null,
  detail: { type: "unknown", input: { answer: "Here it is.", spec }, output: null },
};
const pluginItem = (kind: string, data: unknown) => ({ type: "plugin", id: kind, pluginId: "genui", kind, version: 1, data });

test("only assistant messages turn ui fences into blocks", () => {
  const data = chat([{ type: "user_message", text: fence }, { type: "assistant_message", text: fence }]);
  const rendered = renderChatToHtml(data, options, { genui });
  assert.deepEqual(rendered.genuiBlocks, [{ id: "genui-1", language: "ui", code: spec }]);
  assert.match(rendered.html, /id="genui-data"/);
});

test("without the plugin the fence stays source code", () => {
  const rendered = renderChatToHtml(chat([{ type: "assistant_message", text: fence }]), options);
  assert.equal(rendered.genuiBlocks.length, 0);
  assert.doesNotMatch(rendered.html, /data-genui-id|id="genui-data"/);
  assert.match(rendered.html, /Metric/);
});

test("a spec cannot close the data script", () => {
  const code = 'Text("</script><script>alert(1)</script>")';
  const { html } = renderChatToHtml(chat([{ type: "assistant_message", text: "```ui\n" + code + "\n```" }]), options, { genui });
  assert.doesNotMatch(html, /<script>alert/);
  const json = html.match(/id="genui-data">(.*?)<\/script>/s)![1];
  assert.equal(JSON.parse(json).blocks[0].code, code);
});

test("render_ui is drawn once, with or without its plugin items", () => {
  const items = [
    pluginItem("genui-text", { text: "Here it is." }),
    pluginItem("genui-block", { language: "ui", code: spec, complete: true, fenceIndex: 0 }),
  ];
  for (const entries of [[renderCall], [renderCall, ...items], [...items, renderCall]]) {
    const rendered = renderChatToHtml(chat(entries), { ...options, includeSystemEvents: false }, { genui });
    assert.equal(rendered.genuiBlocks.length, 1);
    assert.equal(rendered.html.match(/Here it is\./g)?.length, 1);
    assert.doesNotMatch(rendered.html, /class="tool-row"/);
  }
});

test("a failed render_ui call stays a tool call", () => {
  const rendered = renderChatToHtml(chat([{ ...renderCall, status: "failed", error: "bad spec" }]), options, { genui });
  assert.equal(rendered.genuiBlocks.length, 0);
  assert.match(rendered.html, /class="tool-row"/);
});

test("the installed plugin draws blocks into the PDF", { skip: !findGenUiInstall() || !detectBrowserPath() }, async () => {
  const paseo = { agents: { ref: () => ({ current: () => ({ cwd: "/tmp" }) }) } } as unknown as PluginHandlerContext["paseo"];
  const bridge = await createGenUiBridge(paseo, "agent_ui");
  assert.ok(bridge);
  await assert.rejects(bridge.call("genui.append_demo", { agentId: "agent_ui" }), /Not available/);
  const failures: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => failures.push(args);
  try {
    const folded = 'Card("Folded", [Details("More", [Text("inside-details")]), Tabs(["One", "Two"], [Text("first-tab"), Details("Deep", [Text("second-tab")])])])';
    const data = chat([{ type: "assistant_message", text: `${fence}\n\n\`\`\`ui\n${folded}\n\`\`\`` }]);
    const { html, title } = renderChatToHtml(data, options, { genui: { ...genui, token: bridge.token } });
    const { pdfBuffer } = await generatePdfBuffer({
      html, title, pageFormat: "A4", theme: "light", locale: "en-US", exportedAt: data.meta.exportedAt, genui: bridge,
    });
    assert.equal(pdfBuffer.subarray(0, 4).toString(), "%PDF");
    assert.deepEqual(failures, []);

    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(pdfBuffer), verbosity: 0 });
    const pdf = await task.promise;
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const text = items.map((item) => ("str" in item ? item.str : "")).join("");
    for (const part of ["$290", "inside-details", "One", "first-tab", "Two", "second-tab"]) assert.ok(text.includes(part), part);
    assert.ok(!text.includes("Card("));
    await task.destroy();
  } finally {
    console.error = original;
  }
});
