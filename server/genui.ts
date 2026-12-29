import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { ExportTheme } from "../shared/contracts";
import { loadPluginModule, pluginRootDir, resolvePluginAsset } from "./resolve-pkg";

type PaseoApi = PluginHandlerContext["paseo"];

export const GENUI_PLUGIN_ID = "genui";
export const GENUI_BLOCK_KIND = "genui-block";
export const GENUI_TEXT_KIND = "genui-text";

export interface GenUiBlockSpec {
  id: string;
  language: "ui" | "app";
  code: string;
}

/** What the headless page needs to draw the blocks: one script and a way to call the plugin's daemon code. */
export interface GenUiBridge {
  script: string;
  token: string;
  call(name: string, input: unknown): Promise<unknown>;
}

export interface GenUiInstall {
  id: string;
  dir: string;
}

function paseoHome(): string {
  return process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
}

/** The enabled Generative UI plugin on this host. Its own code draws the blocks, so they look as in the chat. */
export function findGenUiInstall(home = paseoHome()): GenUiInstall | null {
  try {
    const config = JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as {
      plugins?: Record<string, { path?: unknown; enabled?: unknown }>;
    };
    for (const [id, entry] of Object.entries(config.plugins ?? {})) {
      if (entry?.enabled === false || typeof entry?.path !== "string") continue;
      const manifestPath = join(entry.path, "paseo-plugin.json");
      if (!existsSync(manifestPath) || !existsSync(join(entry.path, "client", "live-ui.tsx"))) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { id?: unknown };
      if (manifest.id === GENUI_PLUGIN_ID) return { id, dir: entry.path };
    }
  } catch {
    // No readable config: the blocks stay source code.
  }
  return null;
}

interface EsbuildApi {
  build(options: Record<string, unknown>): Promise<{ outputFiles: Array<{ text: string }> }>;
}

function packageDir(name: string): string {
  const manifest = resolvePluginAsset(`${name}/package.json`);
  if (!manifest) throw new Error(`The package ${name} is missing.`);
  return dirname(manifest);
}

async function bundle(options: Record<string, unknown>): Promise<string> {
  const esbuild = loadPluginModule<EsbuildApi>("esbuild");
  const result = await esbuild.build({ bundle: true, write: false, logLevel: "silent", ...options });
  return result.outputFiles[0].text;
}

async function buildPageScript(dir: string): Promise<string> {
  const page = join(pluginRootDir(), "server", "genui-page");
  return bundle({
    entryPoints: [join(page, "entry.js")],
    platform: "browser",
    format: "iife",
    target: "chrome110",
    minify: true,
    jsx: "automatic",
    charset: "utf8",
    define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis" },
    alias: {
      "genui-plugin": dir,
      react: packageDir("react"),
      "react-dom": packageDir("react-dom"),
      "react-native": join(page, "react-native.js"),
      "react-native-web": packageDir("react-native-web"),
      "lucide-react": packageDir("lucide-react"),
      zod: packageDir("zod"),
      "@getpaseo/plugin/client/react-native": join(page, "ui.js"),
      "@getpaseo/plugin/client/ui": join(page, "ui.js"),
      "@getpaseo/plugin/client": join(page, "client.js"),
      "@getpaseo/plugin": join(page, "sdk.js"),
    },
  });
}

type RpcHandler = (input: unknown, context: { paseo: PaseoApi }) => unknown;
interface RpcContract {
  name: string;
  input: { parse(value: unknown): unknown };
}
interface SettingsDefinition {
  id: string;
  schema: { parse(value: unknown): unknown };
}

/**
 * Paseo has no call from one plugin to another, so load the plugin's daemon entry a second time and keep only
 * its RPC handlers. File access rules, web lookups and the user's settings stay those of the plugin.
 */
async function loadRpcHandlers(install: GenUiInstall): Promise<Map<string, RpcHandler>> {
  const page = join(pluginRootDir(), "server", "genui-page");
  const entry = join(install.dir, "index.server.ts");
  const code = await bundle({
    entryPoints: [entry],
    platform: "node",
    format: "cjs",
    target: "node20",
    define: { "import.meta.url": JSON.stringify(pathToFileURL(entry).href) },
    alias: {
      zod: packageDir("zod"),
      "@getpaseo/plugin/server": join(page, "sdk.js"),
      "@getpaseo/plugin": join(page, "sdk.js"),
    },
  });
  const module = { exports: {} as { default?: (server: unknown) => unknown } };
  new Function("module", "exports", "require", code)(module, module.exports, createRequire(entry));

  const handlers = new Map<string, RpcHandler>();
  const readSettings = async (definition: SettingsDefinition) => {
    let values: unknown = {};
    try {
      const file = join(paseoHome(), "plugin-settings", install.id, `${definition.id}.json`);
      values = (JSON.parse(readFileSync(file, "utf8")) as { values?: unknown }).values ?? {};
    } catch {
      // Never changed: use the defaults.
    }
    return { status: "ready", revision: "export", values: definition.schema.parse(values) };
  };
  const server = {
    registerSettings: (definition: SettingsDefinition) => ({
      read: () => readSettings(definition),
      subscribe: () => () => {},
    }),
    handle(contract: RpcContract, handler: RpcHandler) {
      handlers.set(contract.name, (input, context) => handler(contract.input.parse(input), context));
    },
  };
  // Hooks and other registrations belong to the running plugin, not to this copy.
  module.exports.default?.(
    new Proxy(server, { get: (target, key) => Reflect.get(target, key) ?? (() => () => {}) }),
  );
  return handlers;
}

let cached: { key: string; script: Promise<string> } | null = null;

function pageScript(dir: string): Promise<string> {
  const key = `${dir}\n${readFileSync(join(dir, "package.json"), "utf8")}`;
  if (cached?.key !== key) {
    const script = buildPageScript(dir);
    cached = { key, script };
    script.catch(() => {
      if (cached?.script === script) cached = null;
    });
  }
  return cached.script;
}

/** RPCs that only read. The page never needs the others. */
const READ_RPC = /^genui\.(load_|web_|project_|sketch_font$)/;

/** Null when the plugin is not installed or its code no longer fits; the export then shows the source. */
export async function createGenUiBridge(paseo: PaseoApi, agentId: string): Promise<GenUiBridge | null> {
  const install = findGenUiInstall();
  if (!install) return null;
  try {
    const [script, handlers] = await Promise.all([pageScript(install.dir), loadRpcHandlers(install)]);
    return {
      script,
      token: randomUUID(),
      async call(name, input) {
        const handler = READ_RPC.test(name) ? handlers.get(name) : undefined;
        if (!handler) throw new Error(`Not available in an export: ${name}`);
        // Blocks belong to the exported chat, so they never read for another agent.
        const scoped = input && typeof input === "object" && "agentId" in input ? { ...input, agentId } : input;
        return handler(scoped, { paseo });
      },
    };
  } catch (error) {
    console.error("[chat-pdf-export] Generative UI blocks stay source code:", error);
    return null;
  }
}

/** Paseo's plugin theme colors, from the palette of the exported document. */
export function genUiTheme(theme: ExportTheme): { colors: Record<string, string> } {
  return {
    colors:
      theme === "dark"
        ? {
            surface0: "#0f1419", surface1: "#161d24", surface2: "#1d2630", border: "#2b3540",
            foreground: "#e6edf3", foregroundMuted: "#8b949e", accent: "#60a5fa", accentForeground: "#0f1419",
            statusSuccess: "#3fb950", statusWarning: "#d29922", statusDanger: "#f85149",
          }
        : {
            surface0: "#ffffff", surface1: "#f8fafc", surface2: "#f1f5f9", border: "#e2e8f0",
            foreground: "#0f172a", foregroundMuted: "#64748b", accent: "#2563eb", accentForeground: "#ffffff",
            statusSuccess: "#16a34a", statusWarning: "#d97706", statusDanger: "#dc2626",
          },
  };
}
