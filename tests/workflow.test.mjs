import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/store.ts";
import { apply } from "../server/workflow.ts";
test("reassignment waits for the active attempt and test inherits review SHA", () => {
  const db = new Store(":memory:");
  const b = db.open("p", "w");
  const target = {
    serverId: "a",
    workspaceId: "w",
    target: { kind: "new", provider: "codex/m" },
  };
  apply(b, {
    kind: "addCard",
    title: "issue",
    description: "",
    workspaceId: "w",
  });
  const c = b.cards[0];
  for (const id of ["review", "test"])
    b.stages.find((s) => s.id === id).assignment = target;
  apply(b, { kind: "move", cardId: c.id, stageId: "review", ref: "main" });
  assert.throws(() =>
    apply(b, { kind: "move", cardId: c.id, stageId: "done", ref: "" }),
  );
  apply(b, { kind: "replace", cardId: c.id, assignment: target });
  assert.equal(c.runs.length, 1);
  c.replacement = null;
  Object.assign(c.runs[0], { status: "complete", sha: "a".repeat(40) });
  apply(b, { kind: "move", cardId: c.id, stageId: "test", ref: "" });
  assert.equal(c.runs[1].ref, "a".repeat(40));
  db.close();
});
test("assignment on Backlog creates a run, and a manual review passes its pinned version to Test", () => {
  const b = new Store(":memory:").open("p", "w");
  const target = {
    serverId: "h",
    workspaceId: "w",
    target: { kind: "existing", agentId: "a" },
  };
  b.stages[0].assignment = target;
  b.stages[4].assignment = target;
  apply(b, {
    kind: "addCard",
    title: "issue",
    description: "",
    workspaceId: "w",
  });
  const c = b.cards[0];
  assert.equal(c.runs.length, 1);
  c.runs[0].status = "complete";
  apply(b, {
    kind: "move",
    cardId: c.id,
    stageId: "review",
    ref: "a".repeat(40),
  });
  apply(b, { kind: "move", cardId: c.id, stageId: "test", ref: "" });
  assert.equal(c.runs[1].ref, "a".repeat(40));
});
