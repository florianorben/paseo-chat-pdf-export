// Stand-in for "@getpaseo/plugin/client/ui" and "/client/react-native" inside the export page.
import * as lucide from "lucide-react";
import { createElement as h } from "react";
import { ScrollView, Text, TextInput } from "react-native";

const pascalCase = (name) => name.replace(/(?:^|[-_\s])([a-z0-9])/g, (_, char) => char.toUpperCase());

export function Icon({ name, size = 16, color = "currentColor", strokeWidth }) {
  const Component = name ? (lucide[name] ?? lucide[pascalCase(name)]) : null;
  // The module also exports helpers such as createLucideIcon; only icon components are objects.
  if (!Component || typeof Component !== "object" || !Component.$$typeof) return null;
  return h(Component, { size, color, ...(strokeWidth ? { strokeWidth } : {}), style: { flexShrink: 0 } });
}

export const Modal = Object.assign(() => null, { Content: () => null });
export const ExternalLink = ({ href, children }) =>
  h("a", { href, style: { color: "inherit", textDecoration: "none", minWidth: 0 } }, children);
export const Markdown = ({ children }) => h(Text, null, children);
export const SidebarRow = () => null;
export const useToast = () => ({ show() {}, error() {} });
export const useRevealedText = (text) => text;
export const copyText = async () => {};
export { ScrollView, TextInput };
