import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/store.ts";
test("one project board, stale writes rejected, failed edits rolled back", () => {
  const db = new Store(":memory:");
  const first = db.open("project", "wk");
  assert.deepEqual(
    first.stages.map((s) => s.name),
    ["Backlog", "Todo", "Doing", "Review", "Test", "Done"],
  );
  assert.equal(db.open("project", "wk2").id, first.id);
  db.edit(first.id, 0, (b) => {
    b.cards.push({ id: "test" });
  });
  assert.throws(() => db.edit(first.id, 0, () => {}));
  assert.throws(() =>
    db.edit(first.id, 1, (b) => {
      b.cards = [];
      throw Error("fail");
    }),
  );
  assert.equal(db.get(first.id).cards.length, 1);
  db.close();
});

test("cross-project list keeps project identity and uses the current stage name", () => {
  const db = new Store(":memory:");
  try {
    db.open("ama", "legacy-workspace");
    db.open("apiman");
    db.edit("ama", 0, (board) => {
      board.cards.push({ id: "a", title: "Update docs", stageId: "backlog" });
      board.stages[0].name = "Planned";
    });
    db.edit("apiman", 0, (board) => {
      board.cards.push({ id: "b", title: "Update docs", stageId: "backlog" });
    });
    assert.deepEqual(
      db.listCards().sort((a, b) => a.cardId.localeCompare(b.cardId)),
      [
        {
          projectId: "ama",
          cardId: "a",
          title: "Update docs",
          stage: "Planned",
        },
        {
          projectId: "apiman",
          cardId: "b",
          title: "Update docs",
          stage: "Backlog",
        },
      ],
    );
    assert.equal(db.open("ama").cards[0].id, "a");
  } finally {
    db.close();
  }
});
