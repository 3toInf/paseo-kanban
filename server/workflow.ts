import { randomUUID } from "node:crypto";
import type { Assignment, Board, Card, Edit, Run } from "../shared/board";
export function active(run?: Run) {
  return (
    !!run && ["preparing", "sending", "running", "unknown"].includes(run.status)
  );
}
export function start(
  board: Board,
  card: Card,
  stageId: string,
  ref: string,
  assigned?: Assignment,
) {
  const stage = board.stages.find((s) => s.id === stageId);
  if (!stage) throw Error("阶段已删除");
  const previous = card.runs.at(-1);
  const assignment = assigned ?? card.overrides[stageId] ?? stage.assignment;
  if (stageId === "review" && !ref && card.stageId === "doing")
    throw Error("请指定开发交付的 commit、分支或 PR");
  const version =
    ref ||
    (stageId === "test" || stageId === card.stageId
      ? card.pinnedSha ||
        (previous?.stageId === card.stageId ? previous.sha : "") ||
        card.ref
      : "");
  card.stageId = stage.id;
  card.ref = version;
  card.pinnedSha = /^[a-f0-9]{40,64}$/.test(version) ? version : "";
  card.replacement = null;
  if (!assignment) return;
  const runId = randomUUID();
  card.runs.push({
    id: runId,
    stageId,
    stageName: stage.name,
    instructions: stage.instructions,
    assignment,
    agentId:
      assignment.target.kind === "existing"
        ? assignment.target.agentId
        : randomUUID(),
    model: assignment.target.kind === "new" ? assignment.target.provider : "",
    ref: version,
    sha: "",
    status: "preparing",
    detail: "",
    created: new Date().toISOString(),
  });
}
export function apply(board: Board, edit: Edit) {
  if (edit.kind === "addCard") {
    const card: Card = {
      id: randomUUID(),
      title: edit.title,
      description: edit.description,
      workspaceId: edit.workspaceId,
      stageId: "backlog",
      ref: "",
      overrides: {},
      runs: [],
      replacement: null,
    };
    board.cards.push(card);
    start(board, card, "backlog", "");
    return;
  }
  if (edit.kind === "stage") {
    const stage = edit.stageId
      ? board.stages.find((s) => s.id === edit.stageId)
      : { id: randomUUID(), name: "", instructions: "", assignment: null };
    if (!stage) throw Error("找不到阶段");
    Object.assign(stage, {
      name: edit.name,
      instructions: edit.instructions,
      assignment: edit.assignment,
    });
    board.stages = board.stages.filter((s) => s.id !== stage.id);
    board.stages.splice(edit.position, 0, stage);
    return;
  }
  const card = board.cards.find((c) => c.id === edit.cardId);
  if (!card) throw Error("找不到工作项");
  const last = card.runs.at(-1);
  if (edit.kind === "assign") {
    if (!board.stages.some((s) => s.id === edit.stageId))
      throw Error("找不到阶段");
    if (edit.assignment) card.overrides[edit.stageId] = edit.assignment;
    else delete card.overrides[edit.stageId];
    return;
  }
  if (edit.kind === "replace") {
    if (active(last)) {
      card.replacement = edit.assignment;
      return;
    }
    start(board, card, card.stageId, last?.sha || card.ref, edit.assignment);
    return;
  }
  if (edit.kind === "close") {
    if (last?.status !== "unknown") throw Error("只可人工核实状态未知的执行");
    last.status = "closed";
    last.detail += " · 人工确认已结束";
    return;
  }
  if (active(last) || card.replacement) throw Error("请先完成当前执行或交接");
  if (
    card.stageId === edit.stageId &&
    (!edit.retry ||
      (last?.stageId === card.stageId &&
        last.status !== "blocked" &&
        last.status !== "closed"))
  )
    throw Error("卡片已经在该阶段");
  start(board, card, edit.stageId, edit.ref);
}
