import { DatabaseSync } from "node:sqlite";
import type { Board } from "../shared/board";
export class Store {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS boards (id TEXT PRIMARY KEY, body TEXT NOT NULL)",
    );
  }
  open(id: string, workspaceId?: string): Board {
    const b: Board = {
      id,
      workspaceId,
      revision: 0,
      cards: [],
      stages: ["Backlog", "Todo", "Doing", "Review", "Test", "Done"].map(
        (name) => ({
          id: name.toLowerCase(),
          name,
          instructions: "",
          assignment: null,
        }),
      ),
    };
    this.db
      .prepare("INSERT OR IGNORE INTO boards VALUES (?,?)")
      .run(id, JSON.stringify(b));
    return this.get(id);
  }
  get(id: string): Board {
    const row = this.db.prepare("SELECT body FROM boards WHERE id=?").get(id);
    if (!row) throw Error("找不到看板");
    return JSON.parse(String(row.body));
  }
  edit(
    id: string,
    revision: number | null,
    change: (board: Board) => void,
  ): Board {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const b = this.get(id);
      if (revision !== null && b.revision !== revision)
        throw Error("看板已更新，请刷新后重试");
      change(b);
      b.revision++;
      this.db
        .prepare("UPDATE boards SET body=? WHERE id=?")
        .run(JSON.stringify(b), id);
      this.db.exec("COMMIT");
      return b;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  listCards() {
    return this.db
      .prepare(`
      SELECT b.id AS projectId, json_extract(c.value,'$.id') AS cardId,
             json_extract(c.value,'$.title') AS title, json_extract(s.value,'$.name') AS stage
      FROM boards b, json_each(b.body,'$.cards') c, json_each(b.body,'$.stages') s
      WHERE json_extract(s.value,'$.id') = json_extract(c.value,'$.stageId')
    `)
      .all()
      .map((row) => ({
        projectId: String(row.projectId),
        cardId: String(row.cardId),
        title: String(row.title),
        stage: String(row.stage),
      }));
  }
  pendingBoards(): string[] {
    return this.db
      .prepare(
        `SELECT DISTINCT boards.id FROM boards, json_each(body,'$.cards') c WHERE json_extract(c.value,'$.replacement') IS NOT NULL OR json_extract(c.value,'$.runs[#-1].status') IN ('preparing','sending','running','unknown')`,
      )
      .all()
      .map((row) => String(row.id));
  }
  close() {
    this.db.close();
  }
}
