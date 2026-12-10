import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { openBoard, readBoard, editBoard, listCards } from "./shared/board.ts";
import { Store } from "./server/store.ts";
import { Engine } from "./server/engine.ts";
import { resolveRevision, sourceDirectory } from "./server/git.ts";
import { apply } from "./server/workflow.ts";
export default function contribute(server: PluginServerContext) {
  const root = join(
    process.env.PASEO_HOME || join(homedir(), ".paseo"),
    "plugin-data",
    "paseo-kanban",
  );
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new Store(join(root, "boards.sqlite"));
  const engine = new Engine(db);
  let timer: ReturnType<typeof setInterval> | undefined;
  let tick: Promise<void> | undefined;
  function wake(
    api: import("@getpaseo/plugin/server").PluginHandlerContext["paseo"],
  ) {
    if (timer) return;
    timer = setInterval(() => {
      if (!tick) {
        tick = (async () => {
          for (const id of db.pendingBoards()) await engine.sync(id, api);
        })()
          .catch((e) => console.error("Kanban reconcile:", e))
          .finally(() => {
            tick = undefined;
          });
      }
    }, 3500);
    timer.unref();
  }
  server.handle(listCards, (_, { paseo }) => {
    wake(paseo);
    return db.listCards();
  });
  server.handle(openBoard, async (input, { paseo }) => {
    wake(paseo);
    if ("projectId" in input) {
      const { projects } = await paseo.projects.list();
      if (!projects.some((project) => project.projectId === input.projectId))
        throw Error("找不到项目");
      return db.open(input.projectId);
    }
    const { workspaceId } = input;
    const w = paseo.workspaces.ref(workspaceId);
    await w.refresh();
    if (!w.projectId) throw Error("workspace 未关联项目");
    return db.open(w.projectId, workspaceId);
  });
  server.handle(readBoard, ({ id }, { paseo }) => {
    wake(paseo);
    return db.get(id);
  });
  server.handle(editBoard, async ({ id, revision, edit }, { paseo }) => {
    wake(paseo);
    if (edit.kind === "addCard" && edit.workspaceId) {
      const w = paseo.workspaces.ref(edit.workspaceId);
      await w.refresh();
      if (w.projectId !== id) throw Error("请选择本项目的 workspace");
    }
    if (edit.kind === "close") {
      const run = db
        .get(id)
        .cards.find((c) => c.id === edit.cardId)
        ?.runs.at(-1);
      if (run?.status !== "unknown") throw Error("请刷新执行状态");
      const remote = await paseo.hosts.client(run.assignment.serverId);
      try {
        const agent = remote.agents.ref(run.agentId);
        const snapshot = await agent.refresh();
        if (
          agent.activeTurn ||
          agent.status === "running" ||
          (snapshot && (await agent.queue.list()).items.length)
        )
          throw Error("会话仍在执行或排队");
      } finally {
        await remote.dispose();
      }
    }
    let pin = "";
    if (edit.kind === "move" && edit.ref) {
      const card = db.get(id).cards.find((c) => c.id === edit.cardId);
      if (!card) throw Error("找不到工作项");
      pin = await resolveRevision(
        await sourceDirectory(paseo, id, card.workspaceId),
        edit.ref,
      );
    }
    db.edit(id, revision, (b) => {
      apply(b, edit);
      if (pin && edit.kind === "move") {
        const card = b.cards.find((c) => c.id === edit.cardId);
        if (!card) throw Error("找不到工作项");
        card.pinnedSha = pin;
        const run = card.runs.at(-1);
        if (run?.stageId === edit.stageId && run.status === "preparing")
          run.sha = pin;
      }
    });
    return db.get(id);
  });
  return async () => {
    clearInterval(timer);
    await tick;
    db.close();
  };
}
