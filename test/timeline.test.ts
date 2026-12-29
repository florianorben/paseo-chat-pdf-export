import assert from "node:assert/strict";
import test from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { loadFullChatTimeline, type TimelineEntry, type TimelinePage } from "../server/timeline";

type PaseoApi = PluginHandlerContext["paseo"];

function makeEntry(seq: number, type: "user_message" | "assistant_message", text: string): TimelineEntry {
  return {
    provider: "claude",
    timestamp: `2026-12-17T10:00:${String(seq).padStart(2, "0")}.000Z`,
    seqStart: seq,
    seqEnd: seq,
    sourceSeqRanges: [{ startSeq: seq, endSeq: seq }],
    collapsed: [],
    item: { type, text },
  };
}

function makePage(overrides: Partial<TimelinePage>): TimelinePage {
  return {
    requestId: "req_1",
    agentId: "agent_1",
    agent: null,
    direction: "tail",
    projection: "projected",
    epoch: "epoch_1",
    reset: false,
    staleCursor: false,
    gap: false,
    window: { minSeq: 1, maxSeq: 10, nextSeq: 11 },
    startCursor: null,
    endCursor: null,
    hasOlder: false,
    hasNewer: false,
    entries: [],
    error: null,
    ...overrides,
  };
}

test("loadFullChatTimeline paginates backwards, applies rewind retirements, deduplicates, and sorts", async () => {
  const calls: Array<{ direction?: string; cursorSeq?: number }> = [];

  const mockPaseo = {
    agents: {
      ref: () => ({
        refresh: async () => ({
          agent: {
            id: "agent_1",
            provider: "claude",
            model: "claude-opus-4",
            cwd: "/Users/test/repo",
            workspaceId: "ws_42",
            title: "Paginated Session",
            createdAt: "2026-12-17T09:59:00.000Z",
          },
          project: null,
        }),
        timeline: {
          refetch: async (opts: { direction?: string; cursor?: { seq: number } } = {}) => {
            calls.push({ direction: opts.direction, cursorSeq: opts.cursor?.seq });
            if (opts.direction === "tail") {
              return makePage({
                direction: "tail",
                hasOlder: true,
                startCursor: { epoch: "epoch_1", seq: 4 },
                // Rewind retired seq 2..3 (range [2, 4))
                retirements: [{ retireFromSeq: 2, seq: 4 }],
                entries: [
                  makeEntry(4, "user_message", "After rewind"),
                  makeEntry(5, "assistant_message", "Final reply"),
                ],
              });
            }
            return makePage({
              direction: "before",
              hasOlder: false,
              startCursor: { epoch: "epoch_1", seq: 1 },
              // Include seq 2 (retired!) and seq 4 (duplicate!) to verify filtering & dedupe
              retirements: [{ retireFromSeq: 2, seq: 4 }],
              entries: [
                makeEntry(1, "user_message", "First question"),
                makeEntry(2, "assistant_message", "Retired reply"),
                makeEntry(4, "user_message", "After rewind"),
              ],
            });
          },
        },
      }),
    },
    workspaces: {
      ref: () => ({
        refresh: async () => ({ id: "ws_42", name: "Main Workspace" }),
      }),
    },
  } as unknown as PaseoApi;

  const result = await loadFullChatTimeline(mockPaseo, "agent_1");

  assert.deepEqual(calls, [
    { direction: "tail", cursorSeq: undefined },
    { direction: "before", cursorSeq: 4 },
  ]);
  assert.equal(result.meta.title, "Paginated Session");
  assert.equal(result.meta.workspaceName, "Main Workspace");
  assert.equal(result.meta.provider, "claude");
  assert.equal(result.meta.model, "claude-opus-4");
  assert.deepEqual(
    result.entries.map((e) => e.seqStart),
    [1, 4, 5],
  );
  assert.equal(result.meta.firstTimestamp, "2026-12-17T10:00:01.000Z");
  assert.equal(result.meta.lastTimestamp, "2026-12-17T10:00:05.000Z");
});

test("loadFullChatTimeline falls back to first user message when agent title is absent", async () => {
  const mockPaseo = {
    agents: {
      ref: () => ({
        refresh: async () => null,
        timeline: {
          refetch: async () =>
            makePage({
              entries: [makeEntry(1, "user_message", "Build a PDF export plugin\nSecond line")],
            }),
        },
      }),
    },
    workspaces: {
      ref: () => ({ refresh: async () => null }),
    },
  } as unknown as PaseoApi;

  const result = await loadFullChatTimeline(mockPaseo, "agent_fallback");
  assert.equal(result.meta.title, "Build a PDF export plugin");
});

test("loadFullChatTimeline throws when daemon returns a timeline error", async () => {
  const mockPaseo = {
    agents: {
      ref: () => ({
        refresh: async () => null,
        timeline: {
          refetch: async () => makePage({ error: "Agent not found" }),
        },
      }),
    },
  } as unknown as PaseoApi;

  await assert.rejects(
    () => loadFullChatTimeline(mockPaseo, "missing"),
    /Failed to load timeline: Agent not found/,
  );
});
