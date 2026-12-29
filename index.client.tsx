import type { PluginClientContext } from "@getpaseo/plugin/client";
import { createPdfExportPill } from "./client/composer-pill";
import { PdfExportPanel, pdfPanelParamsSchema } from "./client/export-panel";
import { messages } from "./client/messages";
import { PdfExportSettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addAgentPanel({
      id: "pdf-export",
      title: messages.message("plugin.panelTitle"),
      icon: "FileDown",
      params: pdfPanelParamsSchema,
      Component: PdfExportPanel,
    }),
  );

  const PdfExportPill = createPdfExportPill(client);
  cleanups.push(
    client.addComposerPillItem({
      id: "pdf-export",
      title: messages.message("plugin.pillTitle"),
      Component: PdfExportPill,
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "export-pdf",
      description: messages.message("plugin.slashDescription"),
      argumentHint: messages.message("plugin.slashArgHint"),
      context: "agent",
      async onSubmit({ args, agent, workspaceLayout }) {
        const trimmed = args.trim().toLowerCase();
        const previewOnly = trimmed === "vorschau" || trimmed === "preview";
        await workspaceLayout.open({
          panelId: "pdf-export",
          params: {
            agentId: agent.id,
            ...(previewOnly ? {} : { autoExport: 1, autoExportFormat: "pdf" }),
          },
        });
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "export-md",
      description: messages.message("plugin.slashMarkdownDescription"),
      argumentHint: messages.message("plugin.slashArgHint"),
      context: "agent",
      async onSubmit({ args, agent, workspaceLayout }) {
        const trimmed = args.trim().toLowerCase();
        const previewOnly = trimmed === "vorschau" || trimmed === "preview";
        await workspaceLayout.open({
          panelId: "pdf-export",
          params: {
            agentId: agent.id,
            ...(previewOnly ? {} : { autoExport: 1, autoExportFormat: "markdown" }),
          },
        });
      },
    }),
  );

  if (typeof client.addAction === "function" && typeof client.addKeybinding === "function") {
    cleanups.push(
      client.addAction({
        id: "export-pdf",
        title: messages.message("plugin.actionTitle"),
        icon: "FileDown",
        context: "agent",
        async run({ agent, workspaceLayout }) {
          await workspaceLayout.open({
            panelId: "pdf-export",
            params: { agentId: agent.id },
          });
        },
      }),
    );
    cleanups.push(
      client.addKeybinding({
        action: "export-pdf",
        combo: "Mod+Shift+E",
      }),
    );
    cleanups.push(
      client.addCommandCenterItem({
        id: "export-pdf",
        action: "export-pdf",
        keywords: ["pdf", "export", "print", "drucken", "markdown", "mermaid", "chat"],
      }),
    );
  } else {
    cleanups.push(
      client.addCommandCenterItem({
        id: "export-pdf",
        title: messages.message("plugin.actionTitle"),
        icon: "FileDown",
        keywords: ["pdf", "export", "print", "drucken", "markdown", "mermaid", "chat"],
        context: "agent",
        async onSelect({ agent, workspaceLayout }) {
          await workspaceLayout.open({
            panelId: "pdf-export",
            params: { agentId: agent.id },
          });
        },
      }),
    );
  }

  cleanups.push(
    client.addSettingsScreen({
      id: "preferences",
      title: messages.message("plugin.settingsTitle"),
      icon: "FileDown",
      Component: PdfExportSettingsScreen,
    }),
  );

  return () => {
    for (const cleanup of cleanups.reverse()) {
      cleanup();
    }
  };
}
