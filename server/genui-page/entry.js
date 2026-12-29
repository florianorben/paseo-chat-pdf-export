// Draws the Generative UI blocks of a chat with the plugin's own components, for printing.
import { Component, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { TimelineBlockItem } from "genui-plugin/client/live-ui";
import * as render from "genui-plugin/client/render";
import { pendingRpcs } from "./client.js";

const { blocks, agentId, theme } = JSON.parse(document.getElementById("genui-data").textContent);
const MAX_WAIT_MS = 30_000;
const QUIET_MS = 350;

class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Nobody can click on paper: Details print open, and every tab prints with its label, one below the other. */
function openCollapsed(renderers) {
  const { Details, Tabs } = renderers ?? {};
  if (Details) renderers.Details = ({ props }) => h(Details, { props: { ...props, open: true } });
  if (Tabs) {
    renderers.Tabs = ({ props }) => {
      const { labels, children } = props;
      if (!Array.isArray(labels) || !Array.isArray(children)) return h(Tabs, { props });
      return h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 } },
        labels.map((label, i) =>
          h(Tabs, { key: i, props: { ...props, labels: [label], children: children.slice(i, i + 1) } }),
        ),
      );
    };
  }
}
openCollapsed(render.RENDERERS);

const errors = [];
let lastChange = performance.now();
new MutationObserver(() => {
  lastChange = performance.now();
}).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });

for (const block of blocks) {
  const figure = document.querySelector(`[data-genui-id="${block.id}"]`);
  const mount = figure.querySelector(".genui-mount");
  const item = {
    type: "plugin",
    kind: "genui-block",
    version: 1,
    data: { language: block.language, code: block.code, complete: true, fenceIndex: 0, messageId: block.id },
  };
  figure.classList.add("genui-live");
  createRoot(mount).render(
    h(
      Boundary,
      {
        onError(error) {
          errors.push(error instanceof Error ? error.message : String(error));
          // Shows the source again, which is part of the document.
          figure.classList.remove("genui-live");
        },
      },
      h(TimelineBlockItem, {
        agentId,
        item,
        timestamp: new Date(0),
        theme,
        layout: { compact: false, platform: "web" },
        playAudio: async () => {},
      }),
    ),
  );
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The "Source" switch below each block does nothing on paper. */
function hideSourceSwitch(mount) {
  const labels = [...mount.querySelectorAll("div")].filter(
    (el) => el.childElementCount === 0 && /^Source( \(\d+ files?\))?$/.test(el.textContent),
  );
  const row = labels.at(-1)?.parentElement?.parentElement?.parentElement;
  if (row && row !== mount && row.textContent.length < 60) row.style.display = "none";
}

/** Table columns are narrower on paper than in the chat; wrap a badge there instead of cutting it off. */
function wrapBadges(mount) {
  for (const pill of mount.querySelectorAll("div")) {
    if (pill.scrollWidth <= pill.clientWidth || parseFloat(getComputedStyle(pill).borderTopLeftRadius) < 999) continue;
    const label = pill.lastElementChild;
    if (!label || label.childElementCount > 0) continue;
    Object.assign(label.style, { flexShrink: "1", minWidth: "0", overflowWrap: "anywhere" });
    pill.style.borderRadius = "10px";
  }
}

/** Browsers cannot break a scroll container across pages, so open up those that show everything anyway. */
function allowPageBreaks(mount) {
  for (const el of mount.querySelectorAll("div")) {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowX === "visible" && overflowY === "visible") continue;
    if (el.offsetHeight < 300) continue;
    if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) {
      el.style.setProperty("overflow", "visible", "important");
    }
  }
}

globalThis.__PASEO_GENUI_READY__ = async () => {
  const started = performance.now();
  await pause(QUIET_MS);
  while (performance.now() - started < MAX_WAIT_MS) {
    if (pendingRpcs() === 0 && performance.now() - lastChange > QUIET_MS) break;
    await pause(50);
  }
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  await document.fonts?.ready;
  for (const mount of document.querySelectorAll(".genui-live .genui-mount")) {
    hideSourceSwitch(mount);
    wrapBadges(mount);
    allowPageBreaks(mount);
    // Keep a card on one page when that leaves at most about half a page empty.
    if (mount.offsetHeight < 520) mount.style.breakInside = "avoid";
  }
  return { rendered: document.querySelectorAll(".genui-live").length, errors, pending: pendingRpcs() };
};
