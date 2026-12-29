import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ExportTheme, OutputDestination, PageFormat, PdfPreviewPage } from "../shared/contracts";
import { escapeHtml, formatDateTime, type MermaidDiagramSpec } from "./html-renderer";
import type { GenUiBridge } from "./genui";
import { resolvePluginAsset } from "./resolve-pkg";

interface MinimalWebSocket {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

interface MinimalWebSocketConstructor {
  new (url: string): MinimalWebSocket;
}

function getWebSocketConstructor(): MinimalWebSocketConstructor {
  const ctor = (globalThis as unknown as { WebSocket?: MinimalWebSocketConstructor }).WebSocket;
  if (typeof ctor !== "function") {
    throw new Error("Node WebSocket API is unavailable (Node >= 22 required).");
  }
  return ctor;
}

const MAC_BROWSER_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Arc.app/Contents/MacOS/Arc",
];

const LINUX_BROWSER_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/usr/bin/microsoft-edge",
  "/usr/bin/brave-browser",
];

const WIN_BROWSER_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

export function detectBrowserPath(configuredPath?: string): string | null {
  const trimmed = configuredPath?.trim();
  if (trimmed) {
    const expanded = expandHome(trimmed);
    if (existsSync(expanded)) return expanded;
  }

  const candidates =
    process.platform === "darwin"
      ? MAC_BROWSER_CANDIDATES
      : process.platform === "win32"
        ? WIN_BROWSER_CANDIDATES
        : LINUX_BROWSER_CANDIDATES;

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function expandHome(inputPath: string): string {
  if (inputPath === "~") return homedir();
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return join(homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function getDefaultOutputDir(): string {
  const downloads = join(homedir(), "Downloads");
  if (existsSync(downloads)) return downloads;
  return homedir();
}

export function outputDirPath(configuredDir?: string): string {
  const trimmed = configuredDir?.trim();
  return trimmed ? resolve(expandHome(trimmed)) : getDefaultOutputDir();
}

export function selectOutputDir(defaultDir: string, workspaceDir: string | null, destination?: OutputDestination): string {
  if (!destination || destination.mode === "default") return outputDirPath(defaultDir);
  if (destination.mode === "workspace") {
    if (!workspaceDir) throw new Error("The workspace has no available local directory.");
    return resolve(workspaceDir);
  }
  const expanded = expandHome(destination.path.trim());
  if (!expanded) throw new Error("Enter an output folder.");
  if (isAbsolute(expanded)) return resolve(expanded);
  if (!workspaceDir) throw new Error("Enter an absolute path or choose a workspace first.");
  return resolve(workspaceDir, expanded);
}

export function resolveOutputDir(configuredDir?: string): string {
  const target = outputDirPath(configuredDir);
  mkdirSync(target, { recursive: true });
  return target;
}

export function sanitizeFileName(raw: string, defaultExt = ".pdf"): string {
  const normalizedExt = defaultExt.startsWith(".") ? defaultExt.toLowerCase() : `.${defaultExt.toLowerCase()}`;
  const base = basename(raw).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  const withExt = base.toLowerCase().endsWith(normalizedExt)
    ? base
    : `${base || "paseo-chat"}${normalizedExt}`;
  return withExt;
}

export function allocateUniqueFilePath(dir: string, fileName: string, defaultExt = ".pdf"): string {
  const safe = sanitizeFileName(fileName, defaultExt);
  const ext = extname(safe) || defaultExt;
  const stem = safe.slice(0, -ext.length) || "paseo-chat";
  let candidate = join(dir, `${stem}${ext}`);
  let counter = 2;
  while (existsSync(candidate) && counter < 1000) {
    candidate = join(dir, `${stem}-${counter}${ext}`);
    counter += 1;
  }
  return candidate;
}

export function getMermaidScriptFileUrl(): string | null {
  const mermaidPath = resolvePluginAsset("mermaid/dist/mermaid.min.js");
  return mermaidPath ? pathToFileURL(mermaidPath).href : null;
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message?: string; code?: number };
}

class CdpSession {
  private ws: MinimalWebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void }
  >();
  private eventListeners = new Map<string, Array<(params: Record<string, unknown>) => void>>();
  private closed = false;

  private constructor(ws: MinimalWebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      try {
        const raw = typeof event.data === "string" ? event.data : String(event.data ?? "");
        const msg = JSON.parse(raw) as CdpMessage;
        if (typeof msg.id === "number") {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) {
              entry.reject(new Error(msg.error.message ?? `CDP error ${msg.error.code ?? ""}`));
            } else {
              entry.resolve(msg.result ?? {});
            }
          }
        } else if (msg.method) {
          const handlers = this.eventListeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) {
              fn(msg.params ?? {});
            }
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });
    ws.addEventListener("close", () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        entry.reject(new Error("CDP connection closed unexpectedly."));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string, timeoutMs = 15_000): Promise<CdpSession> {
    const WebSocketCtor = getWebSocketConstructor();
    return new Promise((resolvePromise, rejectPromise) => {
      const ws = new WebSocketCtor(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        rejectPromise(new Error("Timed out connecting to headless browser."));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolvePromise(new CdpSession(ws));
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        rejectPromise(new Error("WebSocket connection to headless browser failed."));
      });
    });
  }

  send(method: string, params: Record<string, unknown> = {}, timeoutMs = 45_000): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error("CDP connection is already closed."));
    }
    const id = this.nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP command "${method}" timed out.`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolvePromise(value);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectPromise(err);
        },
      });

      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method: string, timeoutMs = 30_000): Promise<Record<string, unknown>> {
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        remove();
        rejectPromise(new Error(`Timed out waiting for browser event "${method}".`));
      }, timeoutMs);

      const handler = (params: Record<string, unknown>) => {
        clearTimeout(timer);
        remove();
        resolvePromise(params);
      };

      const remove = () => {
        const list = this.eventListeners.get(method);
        if (!list) return;
        const idx = list.indexOf(handler);
        if (idx >= 0) list.splice(idx, 1);
      };

      const existing = this.eventListeners.get(method) ?? [];
      existing.push(handler);
      this.eventListeners.set(method, existing);
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): void {
    this.eventListeners.set(method, [...(this.eventListeners.get(method) ?? []), handler]);
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function withHeadlessChromePage<T>(
  browserPath: string,
  fn: (session: CdpSession, tempDir: string) => Promise<T>,
): Promise<T> {
  const tempDir = mkdtempSync(join(tmpdir(), "paseo-pdf-"));
  const profileDir = join(tempDir, "chrome-profile");
  mkdirSync(profileDir, { recursive: true });

  const child = spawn(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--metrics-recording-only",
      "--allow-file-access-from-files",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let session: CdpSession | null = null;
  let stderrBuffer = "";

  try {
    const debugPort = await new Promise<number>((resolvePort, rejectPort) => {
      const timer = setTimeout(() => {
        rejectPort(
          new Error(
            `Failed to launch headless browser (timeout). Output: ${stderrBuffer.slice(0, 400)}`,
          ),
        );
      }, 20_000);

      const onData = (chunk: Buffer) => {
        stderrBuffer += chunk.toString("utf8");
        const match = stderrBuffer.match(/DevTools listening on ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\//);
        if (match) {
          clearTimeout(timer);
          resolvePort(Number(match[1]));
        }
      };

      child.stderr.on("data", onData);
      child.once("error", (err) => {
        clearTimeout(timer);
        rejectPort(new Error(`Failed to start browser: ${err.message}`));
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        rejectPort(
          new Error(
            `Browser exited prematurely (code ${code ?? "null"}). ${stderrBuffer.slice(0, 400)}`,
          ),
        );
      });
    });

    const targetsResponse = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    if (!targetsResponse.ok) {
      throw new Error(`DevTools target list unreachable (HTTP ${targetsResponse.status}).`);
    }
    const targets = (await targetsResponse.json()) as Array<{
      type?: string;
      webSocketDebuggerUrl?: string;
    }>;
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No browser page target found for PDF rendering.");
    }

    session = await CdpSession.connect(pageTarget.webSocketDebuggerUrl);
    await session.send("Page.enable");
    await session.send("Runtime.enable");

    return await fn(session, tempDir);
  } finally {
    session?.close();
    if (!child.killed) {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          if (!child.killed) child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 1500).unref();
    }
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

/** Left and right page margin in inches. */
const MARGIN_X = 0.55;
export const GENUI_SCRIPT_FILE = "genui-page.js";

export interface PrintPdfParams {
  html: string;
  title: string;
  pageFormat: PageFormat;
  theme: ExportTheme;
  locale: string;
  exportedAt: string;
  browserPath?: string;
  includePageNumbers?: boolean;
  /** Draws the Generative UI blocks of the document. */
  genui?: GenUiBridge | null;
}

export interface PrintPdfResult {
  pdfBuffer: Buffer;
  mermaidRendered: number;
  mermaidErrors: number;
}

/** Lets the page call the read-only daemon code of the Generative UI plugin. */
async function connectGenUi(session: CdpSession, genui: GenUiBridge): Promise<void> {
  session.on("Runtime.bindingCalled", (params) => {
    if (params.name !== "__paseoGenuiRpc") return;
    let request: { token?: unknown; id?: unknown; name?: unknown; input?: unknown };
    try {
      request = JSON.parse(String(params.payload));
    } catch {
      return;
    }
    // The binding also exists in the sandboxed frames of ```app blocks, which cannot read the token.
    if (request.token !== genui.token || typeof request.id !== "number") return;
    const id = request.id;
    const reply = (ok: boolean, value: unknown) =>
      session
        .send("Runtime.evaluate", {
          expression: `__paseoGenuiResult(${id}, ${ok}, ${JSON.stringify(value) ?? "null"})`,
        })
        .catch(() => {});
    genui.call(String(request.name), request.input).then(
      (value) => reply(true, value),
      (error: unknown) => reply(false, error instanceof Error ? error.message : String(error)),
    );
  });
  await session.send("Runtime.addBinding", { name: "__paseoGenuiRpc" });
}

export async function generatePdfBuffer(params: PrintPdfParams): Promise<PrintPdfResult> {
  const browserPath = detectBrowserPath(params.browserPath);
  if (!browserPath) {
    throw new Error(
      "No compatible browser (Google Chrome, Chromium, Microsoft Edge, or Brave) found. Configure a custom browser path in plugin settings.",
    );
  }

  const paperWidth = params.pageFormat === "Letter" ? 8.5 : 8.27;
  const paperHeight = params.pageFormat === "Letter" ? 11.0 : 11.69;
  const isDark = params.theme === "dark";
  const de = params.locale.toLowerCase().startsWith("de");
  const mutedColor = isDark ? "#8b949e" : "#64748b";
  const formattedExportTime = formatDateTime(params.exportedAt, params.locale);

  const headerTemplate = `
    <div style="width:100%;font-size:8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:${mutedColor};padding:0 14mm;display:flex;justify-content:space-between;align-items:center;">
      <span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(params.title)}</span>
    </div>
  `;

  const footerTemplate = `
    <div style="width:100%;font-size:8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:${mutedColor};padding:0 14mm;display:flex;justify-content:space-between;align-items:center;">
      <span>${de ? "Exportiert" : "Exported"}: ${escapeHtml(formattedExportTime)}</span>
      ${params.includePageNumbers ? `<span>${de ? "Seite" : "Page"} <span class="pageNumber"></span> / <span class="totalPages"></span></span>` : ""}
    </div>
  `;

  return await withHeadlessChromePage(browserPath, async (session, tempDir) => {
    const htmlPath = join(tempDir, "chat-export.html");
    writeFileSync(htmlPath, params.html, "utf8");
    if (params.genui) {
      writeFileSync(join(tempDir, GENUI_SCRIPT_FILE), params.genui.script, "utf8");
      await connectGenUi(session, params.genui);
      // The components measure themselves in JavaScript, so lay out at the printed width from the start.
      await session.send("Emulation.setEmulatedMedia", { media: "print" });
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: Math.floor((paperWidth - 2 * MARGIN_X) * 96), height: 1000, deviceScaleFactor: 2, mobile: false,
      });
    }

    const loaded = session.waitForEvent("Page.loadEventFired", 30_000);
    await session.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
    await loaded;

    let mermaidRendered = 0;
    let mermaidErrors = 0;

    const readyEval = await session.send(
      "Runtime.evaluate",
      {
        expression:
          "(async () => typeof window.__PASEO_WAIT_READY__ === 'function' ? await window.__PASEO_WAIT_READY__() : { mermaidRendered: 0, mermaidErrors: 0 })()",
        awaitPromise: true,
        returnByValue: true,
      },
      60_000,
    );

    const readyValue = (
      readyEval.result as { value?: { mermaidRendered?: number; mermaidErrors?: number } } | undefined
    )?.value;
    if (readyValue) {
      mermaidRendered = Number(readyValue.mermaidRendered ?? 0);
      mermaidErrors = Number(readyValue.mermaidErrors ?? 0);
    }

    if (params.genui) {
      const genuiEval = await session.send(
        "Runtime.evaluate",
        {
          expression:
            "typeof __PASEO_GENUI_READY__ === 'function' ? __PASEO_GENUI_READY__() : { rendered: 0, errors: ['The page script did not start.'], pending: 0 }",
          awaitPromise: true,
          returnByValue: true,
        },
        60_000,
      );
      const state = (genuiEval.result as { value?: { errors: string[]; pending: number } } | undefined)?.value;
      if (state?.errors.length || state?.pending) {
        console.error("[chat-pdf-export] Generative UI:", JSON.stringify(state));
      }
    }

    const pdfResult = await session.send(
      "Page.printToPDF",
      {
        landscape: false,
        displayHeaderFooter: true,
        headerTemplate,
        footerTemplate,
        printBackground: true,
        preferCSSPageSize: false,
        paperWidth,
        paperHeight,
        marginTop: 0.65,
        marginBottom: 0.65,
        marginLeft: MARGIN_X,
        marginRight: MARGIN_X,
      },
      60_000,
    );

    const base64Data = typeof pdfResult.data === "string" ? pdfResult.data : "";
    if (!base64Data) {
      throw new Error("Headless browser returned empty PDF data.");
    }

    return {
      pdfBuffer: Buffer.from(base64Data, "base64"),
      mermaidRendered,
      mermaidErrors,
    };
  });
}

/** Render one page of the actual exported PDF using the browser's PDF.js renderer.
 * The original PDF stays on the daemon and only the requested page image crosses the plugin RPC.
 */
export async function renderPdfPage(pdfBuffer: Buffer, page: number, configuredBrowserPath?: string): Promise<PdfPreviewPage> {
  const browserPath = detectBrowserPath(configuredBrowserPath);
  const modulePath = resolvePluginAsset("pdfjs-dist/build/pdf.min.mjs");
  const workerPath = resolvePluginAsset("pdfjs-dist/build/pdf.worker.min.mjs");
  if (!browserPath || !modulePath || !workerPath) throw new Error("The PDF preview engine is unavailable.");

  const packageDir = dirname(dirname(modulePath));
  return withHeadlessChromePage(browserPath, async (session, tempDir) => {
    const htmlPath = join(tempDir, "preview.html");
    const pdfPath = join(tempDir, "preview.pdf");
    writeFileSync(htmlPath, "<!doctype html><meta charset=utf-8><title>PDF preview</title>");
    writeFileSync(pdfPath, pdfBuffer);
    const loaded = session.waitForEvent("Page.loadEventFired");
    await session.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
    await loaded;

    const result = await session.send("Runtime.evaluate", {
      expression: `(async () => {
        const pdfjs = await import(${JSON.stringify(pathToFileURL(modulePath).href)});
        pdfjs.GlobalWorkerOptions.workerSrc = ${JSON.stringify(pathToFileURL(workerPath).href)};
        const bytes = new Uint8Array(await (await fetch(${JSON.stringify(pathToFileURL(pdfPath).href)})).arrayBuffer());
        const task = pdfjs.getDocument({
          data: bytes, isEvalSupported: false, useSystemFonts: true,
          cMapUrl: ${JSON.stringify(pathToFileURL(join(packageDir, "cmaps") + "/").href)},
          cMapPacked: true,
          standardFontDataUrl: ${JSON.stringify(pathToFileURL(join(packageDir, "standard_fonts") + "/").href)},
          wasmUrl: ${JSON.stringify(pathToFileURL(join(packageDir, "wasm") + "/").href)},
        });
        const pdf = await task.promise;
        try {
          const number = ${page};
          if (number < 1 || number > pdf.numPages) throw new Error("Page out of range");
          const pdfPage = await pdf.getPage(number);
          const base = pdfPage.getViewport({ scale: 1 });
          const viewport = pdfPage.getViewport({ scale: Math.min(1600 / base.width, 2400 / base.height) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const canvasContext = canvas.getContext("2d", { alpha: false });
          await pdfPage.render({ canvas, canvasContext, viewport, background: "#ffffff" }).promise;
          return { page: number, pageCount: pdf.numPages, width: canvas.width, height: canvas.height, image: canvas.toDataURL("image/jpeg", 0.92) };
        } finally { await task.destroy(); }
      })()`,
      awaitPromise: true,
      returnByValue: true,
    }, 60_000);

    const value = (result.result as { value?: PdfPreviewPage } | undefined)?.value;
    if (!value?.image?.startsWith("data:image/jpeg;base64,")) {
      const details = result.exceptionDetails as { exception?: { description?: string }; text?: string } | undefined;
      throw new Error(details?.exception?.description || details?.text || "PDF.js could not render the page.");
    }
    return value;
  });
}

const MAX_MERMAID_CACHE = 200;
const mermaidSvgCache = new Map<string, string>();

function setCachedMermaidSvg(hash: string, svg: string): void {
  if (mermaidSvgCache.size >= MAX_MERMAID_CACHE) {
    const oldestKey = mermaidSvgCache.keys().next().value;
    if (oldestKey) mermaidSvgCache.delete(oldestKey);
  }
  mermaidSvgCache.set(hash, svg);
}

export async function renderMermaidSvgsForPreview(
  diagrams: readonly MermaidDiagramSpec[],
  theme: ExportTheme,
  configuredBrowserPath?: string,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const missing: MermaidDiagramSpec[] = [];

  for (const diagram of diagrams) {
    const cached = mermaidSvgCache.get(diagram.hash);
    if (cached) {
      result.set(diagram.hash, cached);
    } else if (!missing.some((m) => m.hash === diagram.hash)) {
      missing.push(diagram);
    }
  }

  if (missing.length === 0) return result;

  const browserPath = detectBrowserPath(configuredBrowserPath);
  const mermaidScriptUrl = getMermaidScriptFileUrl();
  if (!browserPath || !mermaidScriptUrl) {
    return result;
  }

  const mermaidTheme = theme === "dark" ? "dark" : "default";

  try {
    const renderedMap = await withHeadlessChromePage(browserPath, async (session, tempDir) => {
      const htmlPath = join(tempDir, "mermaid-batch.html");
      const batchHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <script src="${escapeHtml(mermaidScriptUrl)}"></script>
</head>
<body>
  <script>
    window.__RENDER_BATCH__ = async function(items, theme) {
      mermaid.initialize({
        startOnLoad: false,
        theme: theme,
        securityLevel: 'loose',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif',
        flowchart: { useMaxWidth: true, htmlLabels: true },
        sequence: { useMaxWidth: true },
        gantt: { useMaxWidth: true },
        er: { useMaxWidth: true },
        class: { useMaxWidth: true },
        state: { useMaxWidth: true }
      });
      const out = {};
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        try {
          const res = await mermaid.render('preview-mmd-' + i, item.code);
          out[item.hash] = res.svg;
        } catch {
          // Leave missing so HTML renderer falls back cleanly
        }
      }
      return out;
    };
  </script>
</body>
</html>`;
      writeFileSync(htmlPath, batchHtml, "utf8");

      const loaded = session.waitForEvent("Page.loadEventFired", 20_000);
      await session.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
      await loaded;

      const evalRes = await session.send(
        "Runtime.evaluate",
        {
          expression: `window.__RENDER_BATCH__(${JSON.stringify(missing.map((d) => ({ hash: d.hash, code: d.code })))}, ${JSON.stringify(mermaidTheme)})`,
          awaitPromise: true,
          returnByValue: true,
        },
        45_000,
      );

      return ((evalRes.result as { value?: Record<string, string> } | undefined)?.value ?? {}) as Record<
        string,
        string
      >;
    });

    for (const [hash, svg] of Object.entries(renderedMap)) {
      if (typeof svg === "string" && svg.trim().startsWith("<svg")) {
        setCachedMermaidSvg(hash, svg);
        result.set(hash, svg);
      }
    }
  } catch (err) {
    console.error("[chat-pdf-export] Mermaid preview rendering failed:", err);
  }

  return result;
}

export function openFileOnHost(filePath: string, revealInFolder: boolean): Promise<boolean> {
  return new Promise((resolvePromise) => {
    let command: string;
    let args: string[];

    if (process.platform === "darwin") {
      command = "open";
      args = revealInFolder ? ["-R", filePath] : [filePath];
    } else if (process.platform === "win32") {
      if (revealInFolder) {
        command = "explorer";
        args = [`/select,${filePath}`];
      } else {
        command = "cmd";
        args = ["/c", "start", "", filePath];
      }
    } else {
      command = "xdg-open";
      args = [revealInFolder ? resolve(filePath, "..") : filePath];
    }

    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
    });

    child.once("error", () => resolvePromise(false));
    child.once("spawn", () => {
      child.unref();
      resolvePromise(true);
    });
  });
}
