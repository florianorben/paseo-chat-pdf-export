import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

declare const __filename: string | undefined;

const PLUGIN_ID = "chat-pdf-export";
const PROBE_SPECIFIER = "mermaid/dist/mermaid.min.js";

let cachedRequire: NodeRequire | null = null;

function manifestId(dir: string): unknown {
  try {
    return (JSON.parse(readFileSync(join(dir, "paseo-plugin.json"), "utf8")) as { id?: unknown }).id;
  } catch {
    return undefined;
  }
}

/**
 * Paseo evaluates the bundled server code via `eval` with cwd "/", so neither
 * `__filename` nor `import.meta.url` nor `process.cwd()` points at the plugin
 * directory. The daemon config records the directory for every plugin
 * (local directory plugins as well as npm/git installs), so look it up there.
 */
function pluginDirsFromPaseoConfig(): string[] {
  const dirs: string[] = [];
  const paseoHome = process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
  try {
    const raw = readFileSync(join(paseoHome, "config.json"), "utf8");
    const config = JSON.parse(raw) as { plugins?: Record<string, { path?: unknown }> };
    // The installation ID can differ from the manifest ID, so compare the manifests.
    for (const entry of Object.values(config.plugins ?? {})) {
      const dir = typeof entry?.path === "string" ? entry.path.trim() : "";
      if (dir && manifestId(dir) === PLUGIN_ID) dirs.push(dir);
    }
  } catch {
    // Config missing or unreadable
  }
  return dirs;
}

function getPluginRequire(): NodeRequire {
  if (cachedRequire) return cachedRequire;

  const candidates: string[] = [];

  if (typeof __filename === "string" && __filename.length > 0) {
    candidates.push(__filename);
  }
  try {
    if (typeof import.meta?.url === "string" && import.meta.url.length > 0) {
      candidates.push(import.meta.url);
    }
  } catch {
    // import.meta unavailable in eval'd CJS bundle
  }
  for (const dir of pluginDirsFromPaseoConfig()) {
    candidates.push(join(dir, "package.json"));
  }
  candidates.push(join(process.cwd(), "package.json"));

  // Prefer the base whose ancestor actually has our node_modules (mermaid / highlight.js / katex).
  for (const base of candidates) {
    try {
      const req = createRequire(base);
      req.resolve(PROBE_SPECIFIER);
      cachedRequire = req;
      return req;
    } catch {
      // Try next candidate
    }
  }

  // Fallback to first valid candidate (not cached, so a later call can retry).
  for (const base of candidates) {
    try {
      return createRequire(base);
    } catch {
      // Try next
    }
  }

  throw new Error("Could not initialize plugin module resolver.");
}

/** The folder that holds this plugin's package.json. */
export function pluginRootDir(): string {
  const root = pluginDirsFromPaseoConfig()[0];
  if (root) return root;
  if (manifestId(process.cwd()) === PLUGIN_ID) return process.cwd();
  throw new Error("Could not find the plugin directory.");
}

export function resolvePluginAsset(specifier: string): string | null {
  try {
    const resolved = getPluginRequire().resolve(specifier);
    return existsSync(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

export function loadPluginModule<T>(specifier: string): T {
  return getPluginRequire()(specifier) as T;
}
