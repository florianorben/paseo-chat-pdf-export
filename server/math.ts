import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import katex from "katex";
import type { MarkedExtension, Tokens } from "marked";
import { resolvePluginAsset } from "./resolve-pkg";

export interface MathState {
  used: boolean;
}

interface MathToken extends Tokens.Generic {
  type: "mathBlock" | "mathInline";
  raw: string;
  tex: string;
  display: boolean;
  strict: boolean;
}

export const MATH_CODE_LANGS = new Set(["math", "latex", "tex", "katex"]);

/**
 * Renders TeX to KaTeX HTML. Returns null when `strict` is set and the input
 * is not valid TeX (used for heuristic `$…$` matches and ```latex blocks, so
 * shell variables, prices or full LaTeX documents fall back to plain text/code).
 */
export function renderTex(tex: string, display: boolean, strict: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: strict,
      output: "html",
      strict: "ignore",
      trust: false,
    });
  } catch {
    return null;
  }
}

function wrap(html: string, display: boolean): string {
  return display ? `<div class="math-display">${html}</div>` : `<span class="math-inline">${html}</span>`;
}

// Block-level: $$ … $$ or \[ … \] standing on their own lines.
const BLOCK_DOLLAR = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/;
const BLOCK_BRACKET = /^ {0,3}\\\[([\s\S]+?)\\\][ \t]*(?:\n+|$)/;
// Inline: $$…$$, \[…\], \(…\), $…$ (pandoc rules: no space inside the delimiters,
// opening $ not followed by a digit, closing $ not followed by a digit, no backticks
// inside — keeps "5$ und 10$", "$5 or $10" and `$HOME` code spans as text).
const INLINE_DISPLAY_DOLLAR = /^\$\$((?:\\[\s\S]|[^\\$])+?)\$\$/;
const INLINE_BRACKET = /^\\\[([\s\S]+?)\\\]/;
const INLINE_PAREN = /^\\\(([\s\S]+?)\\\)/;
const INLINE_DOLLAR = /^\$(?![\s$\d])((?:\\[\s\S]|[^\\$\n`])+?)(?<![\s\\])\$(?![\d$])/;

export function createMathExtension(state: MathState): MarkedExtension {
  return {
    extensions: [
      {
        name: "mathBlock",
        level: "block",
        start(src: string) {
          const m = src.match(/^ {0,3}(\$\$|\\\[)/m);
          return m?.index;
        },
        tokenizer(src: string): MathToken | undefined {
          const m = BLOCK_DOLLAR.exec(src) ?? BLOCK_BRACKET.exec(src);
          if (!m) return undefined;
          return { type: "mathBlock", raw: m[0], tex: m[1].trim(), display: true, strict: false };
        },
        renderer(token) {
          const t = token as MathToken;
          const html = renderTex(t.tex, true, false);
          if (html === null) return `<p>${escapeText(t.raw)}</p>`;
          state.used = true;
          return wrap(html, true);
        },
      },
      {
        name: "mathInline",
        level: "inline",
        start(src: string) {
          const m = src.match(/\$|\\[([]/);
          return m?.index;
        },
        tokenizer(src: string): MathToken | undefined {
          let m = INLINE_DISPLAY_DOLLAR.exec(src);
          if (m) return { type: "mathInline", raw: m[0], tex: m[1].trim(), display: true, strict: false };
          m = INLINE_BRACKET.exec(src);
          if (m) return { type: "mathInline", raw: m[0], tex: m[1].trim(), display: true, strict: false };
          m = INLINE_PAREN.exec(src);
          if (m) return { type: "mathInline", raw: m[0], tex: m[1].trim(), display: false, strict: false };
          m = INLINE_DOLLAR.exec(src);
          // Heuristic match: only treat as math if it is valid TeX, otherwise let
          // marked continue normally (so emphasis/links inside still render).
          if (m && renderTex(m[1], false, true) !== null) {
            return { type: "mathInline", raw: m[0], tex: m[1], display: false, strict: true };
          }
          return undefined;
        },
        renderer(token) {
          const t = token as MathToken;
          const html = renderTex(t.tex, t.display, t.strict);
          if (html === null) return escapeText(t.raw);
          state.used = true;
          return wrap(html, t.display);
        },
      },
    ],
  };
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

let cachedKatexCss: string | null = null;

/** KaTeX stylesheet with all woff2 fonts inlined as data URIs (works in file:// PDF render and sandboxed preview). */
export function loadKatexCss(): string {
  if (cachedKatexCss !== null) return cachedKatexCss;
  const cssPath = resolvePluginAsset("katex/dist/katex.min.css");
  if (!cssPath) {
    cachedKatexCss = "";
    return cachedKatexCss;
  }
  const cssDir = dirname(cssPath);
  const css = readFileSync(cssPath, "utf8");
  cachedKatexCss = css.replace(/src:([^;}]+)/g, (full, sources: string) => {
    const woff2 = /url\(([^)]+\.woff2)\)/.exec(sources);
    if (!woff2) return full;
    try {
      const data = readFileSync(join(cssDir, woff2[1].replace(/["']/g, ""))).toString("base64");
      return `src:url(data:font/woff2;base64,${data}) format("woff2")`;
    } catch {
      return full;
    }
  });
  return cachedKatexCss;
}
