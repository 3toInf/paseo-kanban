import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Board, Run } from "../shared/board.ts";
import { resolveRevision, verifyCheckout } from "./git.ts";
import { active, start } from "./workflow.ts";
import type { Store } from "./store.ts";
type Api = PluginHandlerContext["paseo"];
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export class Engine {
  private inFlight = new Set<string>();
  private store: Store;
  constructor(store: Store) {
    this.store = store;
  }
  async sync(id: string, api: Api): Promise<Board> {
    const board = this.store.get(id);
    for (const card of board.cards) {
      let run = this.store
        .get(id)
        .cards.find((c) => c.id === card.id)
        ?.runs.at(-1);
      if (card.replacement && !active(run)) {
        this.store.edit(id, null, (b) => {
          const c = b.cards.find((x) => x.id === card.id);
          if (!c) return;
          if (c.replacement && !active(c.runs.at(-1)))
            start(b, c, c.stageId, c.runs.at(-1)?.sha || c.ref, c.replacement);
        });
        run = this.store
          .get(id)
          .cards.find((c) => c.id === card.id)
          ?.runs.at(-1);
      }
      if (!run || !active(run) || this.inFlight.has(run.id)) continue;
      this.inFlight.add(run.id);
      try {
        await this.step(api, id, card.id, run);
      } finally {
        this.inFlight.delete(run.id);
      }
    }
    return this.store.get(id);
  }
  private async step(api: Api, id: string, cardId: string, run: Run) {
    const board = this.store.get(id);
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return;
    const update = (patch: Partial<Run>) => {
      if (Object.entries(patch).every(([k, v]) => run[k as keyof Run] === v))
        return;
      this.store.edit(id, null, (b) => {
        const latest = b.cards.find((c) => c.id === cardId)?.runs.at(-1);
        if (latest?.id !== run.id || !active(latest)) throw Error("执行已变更");
        Object.assign(latest, patch);
      });
      Object.assign(run, patch);
    };
    let remote: Api | undefined;
    try {
      remote = await api.hosts.client(run.assignment.serverId);
      const workspace = remote.workspaces.ref(run.assignment.workspaceId);
      const target = run.assignment.target;
      let agent = remote.agents.ref(run.agentId);
      if (run.status === "preparing") {
        const source = api.workspaces.ref(card.workspaceId);
        await source.refresh();
        if (source.projectId !== id || !source.directory)
          throw Error("主 workspace 已不可用");
        if (!run.sha)
          update({ sha: await resolveRevision(source.directory, run.ref) });
        await verifyCheckout(workspace.terminals, run.sha);
        if (target.kind === "existing") {
          await agent.refresh();
          if (
            agent.workspaceId !== workspace.id ||
            agent.archivedAt ||
            agent.status !== "idle" ||
            agent.activeTurn
          )
            throw Error("已有会话忙碌、已归档或属于其他 workspace");
        } else {
          // A lost creation acknowledgement can still leave a live session on the target.
          // Keep the attempt and address for reconciliation before another run is allowed.
          update({ status: "sending", detail: "正在创建会话" });
          agent = await workspace.agents.create({
            agentId: run.agentId,
            idempotencyKey: run.id,
            config: { provider: target.provider },
            title: `${card.title} · ${run.stageName}`,
          });
          if (agent.id !== run.agentId) update({ agentId: agent.id });
        }
        const stage = board.stages.find((s) => s.id === run.stageId);
        if (!stage) throw Error("找不到执行阶段");
        const history = card.runs
          .slice(0, -1)
          .slice(-3)
          .map((r) => `${r.stageName} ${r.sha} ${r.detail}`)
          .join("\n");
        const prompt = [
          `[Kanban ${run.id}] ${card.title}`,
          card.description,
          `阶段：${run.stageName}`,
          run.instructions ?? stage.instructions,
          `工作版本：${run.sha}`,
          `交接记录：${history}`,
          "完成本阶段后，给出结果摘要、验证情况和产出版本。最后单独写一行 KANBAN_DONE " +
            run.id,
        ].join("\n\n");
        update({
          status: "sending",
          model: agent.runtimeInfo?.model || run.model,
        });
        await agent.send(prompt, {
          messageId: run.id,
          activeTurnBehavior: "queue",
        });
        update({ status: "running", detail: "" });
        return;
      }
      const snapshot = await agent.refresh();
      if (!snapshot) {
        update({ status: "unknown", detail: "找不到执行会话，请核实派发状态" });
        return;
      }
      if (agent.activeTurn || agent.status === "running") {
        update({ status: "running", detail: "会话执行中" });
        return;
      }
      const page = await agent.timeline.refetch({
        direction: "tail",
        limit: 80,
        wholeTurns: true,
      });
      if (page.error) throw Error(page.error);
      const marker = `KANBAN_DONE ${run.id}`;
      const lastUser = page.entries.findLastIndex(
        (e) => e.item.type === "user_message",
      );
      const user = page.entries[lastUser]?.item;
      const ours =
        user?.type === "user_message" &&
        (user.clientMessageId === run.id ||
          user.text.startsWith(`[Kanban ${run.id}] `));
      const finished =
        snapshot.agent.attentionReason === "finished" &&
        snapshot.agent.status === "idle";
      const reply = page.entries
        .slice(lastUser + 1)
        .map((e) => e.item)
        .findLast(
          (i) =>
            i.type === "assistant_message" &&
            ((ours && finished) ||
              i.text.split(/\r?\n/).some((l) => l.trim() === marker)),
        );
      if (reply?.type === "assistant_message") {
        update({
          status: "complete",
          detail: reply.text.replace(marker, "").trim().slice(-16000),
          model: agent.runtimeInfo?.model || run.model,
        });
        return;
      }
      update({
        status: "unknown",
        detail: agent.lastError || "尚无本次回合的完成记录，请打开会话核实。",
      });
    } catch (e) {
      update({
        status: run.status === "preparing" ? "blocked" : "unknown",
        detail: errorText(e).slice(0, 1500),
      });
    } finally {
      await remote?.dispose().catch(() => {});
    }
  }
}
