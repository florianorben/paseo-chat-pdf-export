import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { defineTranslations } from "@getpaseo/plugin/client";
import de from "../client/locales/de.json";
import en from "../client/locales/en.json";
import { translateLocal } from "../client/messages";

const PLUGIN_ROOT = join(import.meta.dirname, "..");

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(fullKey, value);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [childKey, childVal] of flattenKeys(value as Record<string, unknown>, fullKey)) {
        out.set(childKey, childVal);
      }
    } else {
      assert.fail(`Unexpected non-string leaf at translation key "${fullKey}"`);
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  const matches = value.matchAll(/\{\{\s*([a-zA-Z0-9_]+)(?:,[^}]+)?\s*\}\}/g);
  return Array.from(matches, (m) => m[1]).sort();
}

test("en.json and de.json have matching keys, non-empty strings, and identical placeholders", () => {
  const enMap = flattenKeys(en as Record<string, unknown>);
  const deMap = flattenKeys(de as Record<string, unknown>);

  assert.ok(enMap.size > 40, "Expected substantial translation coverage");

  for (const [key, enVal] of enMap) {
    assert.ok(enVal.trim().length > 0, `Empty English translation for "${key}"`);
    assert.ok(deMap.has(key), `Missing German translation for "${key}"`);
    const deVal = deMap.get(key)!;
    assert.ok(deVal.trim().length > 0, `Empty German translation for "${key}"`);

    assert.deepEqual(
      extractPlaceholders(deVal),
      extractPlaceholders(enVal),
      `Placeholder mismatch for translation key "${key}"`,
    );
  }

  for (const key of deMap.keys()) {
    assert.ok(enMap.has(key), `Extra German translation key not present in en.json: "${key}"`);
  }
});

test("defineTranslations validates EN and DE resources at runtime", () => {
  const bundle = defineTranslations({ resources: { en, de } });
  const ref = bundle.message("plugin.panelTitle");
  assert.ok(ref, "Expected message reference for plugin.panelTitle");
});

test("paseo-plugin.json and OVERVIEW files comply with Paseo publishing rules", () => {
  const manifest = JSON.parse(
    readFileSync(join(PLUGIN_ROOT, "paseo-plugin.json"), "utf8"),
  ) as {
    id: string;
    name?: string;
    description?: string;
    icon?: string;
    media?: string[];
    translations?: Record<string, { name?: string; description?: string; media?: string[] }>;
    requirements?: { paseo?: string };
  };

  const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, "package.json"), "utf8")) as {
    files?: string[];
  };

  assert.equal(manifest.id, "chat-pdf-export");
  assert.ok(manifest.name && manifest.name.trim().length > 0);
  assert.ok(manifest.description && manifest.description.trim().length > 0);
  assert.ok(manifest.requirements?.paseo?.startsWith(">="));
  assert.ok(manifest.translations?.de?.description);
  assert.equal(manifest.translations && "en" in manifest.translations, false);

  // Verify declared icon and media files exist, are valid PNGs, and assets/ is packed.
  assert.ok(pkg.files?.includes("assets/"), "package.json files must include assets/");
  const assetPaths = [
    manifest.icon,
    ...(manifest.media ?? []),
    ...(manifest.translations?.de?.media ?? []),
  ].filter((p): p is string => typeof p === "string" && p.length > 0);

  assert.ok(assetPaths.length >= 3, "Expected icon + EN/DE screenshots declared in manifest");
  for (const relPath of assetPaths) {
    assert.ok(!relPath.includes(".."), `Asset path must not traverse upward: ${relPath}`);
    const bytes = readFileSync(join(PLUGIN_ROOT, relPath));
    assert.deepEqual(
      Array.from(bytes.subarray(0, 4)),
      [0x89, 0x50, 0x4e, 0x47],
      `${relPath} must be a valid PNG file`,
    );
  }

  for (const overviewFile of ["OVERVIEW.md", "OVERVIEW.de.md"]) {
    const content = readFileSync(join(PLUGIN_ROOT, overviewFile), "utf8");
    assert.ok(content.trim().length > 100, `${overviewFile} should be non-empty`);
    assert.ok(!/paseo plugin add/i.test(content), `${overviewFile} must not contain 'paseo plugin add'`);
    assert.ok(!/\bnpm install\b/i.test(content), `${overviewFile} must not contain 'npm install'`);
    assert.ok(!/\bnpm i\b/i.test(content), `${overviewFile} must not contain 'npm i'`);
  }
});
