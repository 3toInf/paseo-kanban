import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { Store } from "../server/store.ts";
import { apply } from "../server/workflow.ts";
import { Engine } from "../server/engine.ts";

test("reload after a lost send reply recovers the original result without a second dispatch", async () => {
  const root = mkdtempSync(join(tmpdir(), "kanban-recovery-"));
  const file = join(root, "db.sqlite");
  let db = new Store(file);
  try {
    const board = db.open("project", "ws");
    db.edit(board.id, 0, (b) => {
      b.stages[0].assignment = {
        serverId: "remote",
        workspaceId: "remote-workspace",
        target: { kind: "new", provider: "codex/m" },
      };
      apply(b, {
        kind: "addCard",
        title: "work",
        description: "",
        workspaceId: "ws",
      });
      b.cards[0].runs[0].status = "sending";
    });
    const run = db.get(board.id).cards[0].runs[0];
    db.close();
    db = new Store(file);
    assert.deepEqual(db.pendingBoards(), [board.id]);
    let online = false;
    let disposed = 0;
    const api = {
      hosts: {
        client: async (id) => {
          assert.equal(id, "remote");
          if (!online) throw Error("lost connection");
          return {
            dispose: async () => {
              disposed++;
            },
            workspaces: { ref: () => ({}) },
            agents: {
              ref: (agentId) => {
                assert.equal(agentId, run.agentId);
                return {
                  status: "idle",
                  refresh: async () => ({
                    agent: { status: "idle", attentionReason: "finished" },
                  }),
                  timeline: {
                    refetch: async () => ({
                      entries: [
                        {
                          item: {
                            type: "user_message",
                            clientMessageId: run.id,
                            text: "work",
                          },
                        },
                        {
                          item: { type: "assistant_message", text: "Reviewed" },
                        },
                      ],
                    }),
                  },
                };
              },
            },
          };
        },
      },
    };
    const engine = new Engine(db);
    let state = await engine.sync(board.id, api);
    assert.equal(state.cards[0].runs[0].status, "unknown");
    online = true;
    state = await engine.sync(board.id, api);
    assert.equal(state.cards[0].runs.length, 1);
    assert.equal(state.cards[0].runs[0].detail, "Reviewed");
    assert.equal(disposed, 1);
    assert.deepEqual(db.pendingBoards(), []);
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
