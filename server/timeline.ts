import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHandlerContext["paseo"];

export type TimelinePage = Awaited<
  ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["refetch"]>
>;
export type TimelineEntry = TimelinePage["entries"][number];

export interface ExportedChatMetadata {
  agentId: string;
  title: string;
  provider: string;
  model: string | null;
  cwd: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  workspaceDirectory?: string | null;
  createdAt: string | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  exportedAt: string;
}

export interface ExportedChatData {
  meta: ExportedChatMetadata;
  entries: TimelineEntry[];
}

const MAX_TIMELINE_PAGES = 500;
const PAGE_LIMIT = 200;

function applyRetirements(
  entries: TimelineEntry[],
  retirements: TimelinePage["retirements"],
): TimelineEntry[] {
  if (!retirements || retirements.length === 0) return entries;
  return entries.filter((entry) => {
    for (const r of retirements) {
      if (entry.seqStart >= r.retireFromSeq && entry.seqStart < r.seq) {
        return false;
      }
    }
    return true;
  });
}

function dedupeAndSort(entries: TimelineEntry[]): TimelineEntry[] {
  const byKey = new Map<string, TimelineEntry>();
  for (const entry of entries) {
    const key = `${entry.seqStart}:${entry.seqEnd}:${entry.item.type}`;
    byKey.set(key, entry);
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.seqStart !== b.seqStart) return a.seqStart - b.seqStart;
    return a.seqEnd - b.seqEnd;
  });
}

export function buildSuggestedFileName(
  title: string,
  now: Date = new Date(),
  ext: ".pdf" | ".md" = ".pdf",
): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const slug = title
    .replace(/ä/gi, "ae")
    .replace(/ö/gi, "oe")
    .replace(/ü/gi, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .toLowerCase();

  return `${datePart}_${slug || "paseo-chat"}${ext}`;
}

export async function loadFullChatTimeline(
  paseo: PaseoApi,
  agentId: string,
  workspaceIdHint?: string,
): Promise<ExportedChatData> {
  const agentHandle = paseo.agents.ref(agentId);

  let refreshedAgent: Awaited<ReturnType<typeof agentHandle.refresh>> = null;
  try {
    refreshedAgent = await agentHandle.refresh();
  } catch {
    // Fall back to timeline page agent metadata if refresh fails.
  }

  let pages = 0;
  let allEntries: TimelineEntry[] = [];
  let page = await agentHandle.timeline.refetch({
    direction: "tail",
    limit: PAGE_LIMIT,
    projection: "projected",
  });

  if (page.error) {
    throw new Error(`Failed to load timeline: ${page.error}`);
  }

  const epoch = page.epoch;
  allEntries = applyRetirements(page.entries, page.retirements);

  let prevCursorSeq = page.startCursor?.seq ?? null;

  while (page.hasOlder && page.startCursor && pages < MAX_TIMELINE_PAGES) {
    pages += 1;
    const nextPage = await agentHandle.timeline.refetch({
      direction: "before",
      cursor: page.startCursor,
      limit: PAGE_LIMIT,
      projection: "projected",
    });

    if (nextPage.error) {
      throw new Error(`Failed to load older timeline entries: ${nextPage.error}`);
    }
    if (nextPage.epoch !== epoch) {
      // Epoch changed mid-fetch: restart once from tail cleanly.
      allEntries = applyRetirements(nextPage.entries, nextPage.retirements);
      break;
    }

    const merged = applyRetirements([...nextPage.entries, ...allEntries], nextPage.retirements);
    allEntries = merged;
    page = nextPage;

    const currentCursorSeq = page.startCursor?.seq ?? null;
    if (currentCursorSeq === null || (prevCursorSeq !== null && currentCursorSeq >= prevCursorSeq)) {
      break;
    }
    prevCursorSeq = currentCursorSeq;
  }

  const sortedEntries = dedupeAndSort(allEntries);

  const agentInfo = refreshedAgent?.agent ?? page.agent ?? null;
  const resolvedWorkspaceId =
    agentInfo?.workspaceId ?? workspaceIdHint ?? null;

  let workspaceName: string | null = null;
  let workspaceDirectory: string | null = null;
  if (resolvedWorkspaceId) {
    try {
      const handle = paseo.workspaces.ref(resolvedWorkspaceId);
      const ws = await handle.refresh();
      workspaceName = ws?.name ?? null;
      workspaceDirectory = handle.directory;
    } catch {
      // Optional workspace name
    }
  }

  const firstUserMsg = sortedEntries.find((e) => e.item.type === "user_message");
  const fallbackTitle =
    firstUserMsg && firstUserMsg.item.type === "user_message"
      ? firstUserMsg.item.text.trim().split(/\r?\n/)[0].slice(0, 72)
      : `Chat ${agentId.slice(0, 8)}`;

  const rawTitle =
    (agentInfo && "title" in agentInfo && typeof agentInfo.title === "string" && agentInfo.title.trim()) ||
    fallbackTitle;

  const createdAt =
    agentInfo && "createdAt" in agentInfo && typeof agentInfo.createdAt === "string"
      ? agentInfo.createdAt
      : null;

  const firstTimestamp = sortedEntries[0]?.timestamp ?? createdAt;
  const lastTimestamp = sortedEntries[sortedEntries.length - 1]?.timestamp ?? null;

  return {
    meta: {
      agentId,
      title: rawTitle,
      provider: agentInfo?.provider ?? sortedEntries[0]?.provider ?? "unknown",
      model: agentInfo?.model ?? null,
      cwd: agentInfo?.cwd ?? null,
      workspaceId: resolvedWorkspaceId,
      workspaceName,
      workspaceDirectory,
      createdAt,
      firstTimestamp,
      lastTimestamp,
      exportedAt: new Date().toISOString(),
    },
    entries: sortedEntries,
  };
}
