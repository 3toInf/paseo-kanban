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
