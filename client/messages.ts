import { defineTranslations, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { useCallback } from "react";
import { pdfExportSettings, type UiLanguage } from "../shared/contracts";
import de from "./locales/de.json";
import en from "./locales/en.json";

export const messages = defineTranslations({
  resources: {
    en,
    de,
  },
});

type TranslationMap = Record<string, unknown>;

const LOCAL_RESOURCES: Record<"en" | "de", TranslationMap> = {
  en: en as TranslationMap,
  de: de as TranslationMap,
};

function lookupKey(resource: TranslationMap, key: string): string | undefined {
  let current: unknown = resource;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

export function translateLocal(
  lang: "en" | "de",
  key: string,
  params?: Record<string, string | number>,
): string {
  const resource = LOCAL_RESOURCES[lang];
  const fallback = LOCAL_RESOURCES.en;

  let template: string | undefined;
  if (params && typeof params.count === "number") {
    const suffix = params.count === 1 ? "_one" : "_other";
    template =
      lookupKey(resource, `${key}${suffix}`) ??
      lookupKey(resource, `${key}_other`) ??
      lookupKey(fallback, `${key}${suffix}`) ??
      lookupKey(fallback, `${key}_other`);
  }
  if (template === undefined) {
    template = lookupKey(resource, key) ?? lookupKey(fallback, key) ?? key;
  }

  if (!params) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)(?:,[^}]+)?\s*\}\}/g, (full, name: string) => {
    const val = params[name];
    return val === undefined ? full : String(val);
  });
}

export function usePluginMessages() {
  const hostI18n = useTranslation(messages);
  const settingsState = useSettings(pdfExportSettings);
  const uiLanguage: UiLanguage =
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto";

  const effectiveLocale =
    uiLanguage === "de" ? "de-DE" : uiLanguage === "en" ? "en-US" : hostI18n.locale;

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      if (uiLanguage === "en" || uiLanguage === "de") {
        return translateLocal(uiLanguage, key, params);
      }
      // Delegate to Paseo's host runtime when set to "auto".
      const fn = hostI18n.t as (k: string, p?: Record<string, string | number>) => string;
      return params ? fn(key, params) : fn(key);
    },
    [hostI18n.t, uiLanguage],
  );

  return {
    t,
    locale: effectiveLocale,
    uiLanguage,
  };
}
