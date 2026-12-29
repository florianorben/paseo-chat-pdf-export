import { useEffect, type RefObject } from "react";
import { Platform } from "react-native";

// React Native Web refs resolve to the underlying host element. Everything here is a no-op on native.
type WebEvent = { preventDefault(): void; stopPropagation(): void; clientX?: number; clientY?: number; key?: string };
type WebElement = {
  title?: string;
  addEventListener?(event: string, callback: (event: WebEvent) => void, capture?: boolean): void;
  removeEventListener?(event: string, callback: (event: WebEvent) => void, capture?: boolean): void;
};

/** Same gate as Paseo: touch sizing follows the primary pointer, not the mere presence of a touch screen. */
export const hasTouchPrimaryPointer = Platform.OS !== "web" || Boolean(
  (globalThis as unknown as { matchMedia?(query: string): { matches: boolean } }).matchMedia?.("(pointer: coarse)").matches,
);

/** Right-click on desktop; the caller keeps a long press for touch. Coordinates are relative to the window. */
export function useWebContextMenu(ref: RefObject<unknown>, onOpen: (point: { x: number; y: number }) => void) {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const element = ref.current as WebElement | null;
    const handler = (event: WebEvent) => {
      event.preventDefault();
      event.stopPropagation();
      onOpen({ x: event.clientX ?? 0, y: event.clientY ?? 0 });
    };
    element?.addEventListener?.("contextmenu", handler);
    return () => element?.removeEventListener?.("contextmenu", handler);
  }, [ref, onOpen]);
}

/** Icon-only controls and truncated labels explain themselves on hover. */
export function useWebTitle(ref: RefObject<unknown>, title: string | undefined) {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const element = ref.current as WebElement | null;
    if (element) element.title = title ?? "";
  }, [ref, title]);
}

export function useWebEscape(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (Platform.OS !== "web" || !active) return;
    const target = globalThis as unknown as WebElement;
    const handler = (event: WebEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    };
    target.addEventListener?.("keydown", handler, true);
    return () => target.removeEventListener?.("keydown", handler, true);
  }, [active, onEscape]);
}

// --- Downloads ------------------------------------------------------------------------------------

// Typecheck without adding "DOM" to tsconfig.json; declare only the browser globals used here.
interface WebBlobConstructor {
  new (parts: Array<Uint8Array>, options?: { type?: string }): unknown;
}

interface WebUrlApi {
  createObjectURL(blob: unknown): string;
  revokeObjectURL(url: string): void;
}

interface WebAnchorElement {
  href: string;
  download: string;
  style: { display: string };
  click(): void;
  remove(): void;
}

interface WebDocument {
  createElement(tag: "a"): WebAnchorElement;
  body?: { appendChild(node: WebAnchorElement): void };
}

declare const Blob: WebBlobConstructor | undefined;
declare const URL: WebUrlApi | undefined;
declare const document: WebDocument | undefined;

export function isWebPlatform(): boolean {
  return Platform.OS === "web";
}

export function canDownloadInBrowser(): boolean {
  return (
    Platform.OS === "web" &&
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof document !== "undefined"
  );
}

export function downloadFileInBrowser(
  bytes: Uint8Array,
  fileName: string,
  mimeType = "application/pdf",
): boolean {
  if (Platform.OS !== "web") return false;
  if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof document === "undefined") {
    return false;
  }

  const blob = new Blob([bytes], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = "none";
  document.body?.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignore
    }
  }, 10_000);

  return true;
}

export function downloadPdfInBrowser(bytes: Uint8Array, fileName: string): boolean {
  return downloadFileInBrowser(bytes, fileName, "application/pdf");
}
