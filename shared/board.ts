import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
const id = z.string().trim().min(1).max(512);
const title = z.string().trim().min(1).max(240);
const note = z.string().max(16000);
export const assignment = z.object({
  serverId: id,
  workspaceId: id,
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("new"), provider: id }),
    z.object({ kind: z.literal("existing"), agentId: id }),
  ]),
});
export type Assignment = z.infer<typeof assignment>;
const stage = z.object({
  id,
  name: title,
  instructions: note,
  assignment: assignment.nullable(),
});
const run = z.object({
  id,
  stageId: id,
  stageName: title,
  instructions: note.optional(),
  assignment,
  agentId: id,
  model: z.string(),
  ref: z.string(),
  sha: z.string(),
  status: z.enum([
    "preparing",
    "sending",
    "running",
    "complete",
    "blocked",
    "unknown",
    "closed",
  ]),
  detail: z.string(),
  created: z.string(),
});
export type Run = z.infer<typeof run>;
const card = z.object({
  id,
  title,
  description: note,
  workspaceId: id.optional(),
  stageId: id,
  ref: z.string(),
  pinnedSha: z.string().optional(),
  overrides: z.record(id, assignment),
  runs: z.array(run),
  replacement: assignment.nullable(),
});
export type Card = z.infer<typeof card>;
export const board = z.object({
  id,
  workspaceId: id.optional(),
  revision: z.number().int(),
  stages: z.array(stage),
  cards: z.array(card),
});
export type Board = z.infer<typeof board>;
export const openBoard = defineRpc({
  name: "board.open",
  input: z.union([z.object({ projectId: id }), z.object({ workspaceId: id })]),
  output: board,
});
export const readBoard = defineRpc({
  name: "board.read",
  input: z.object({ id }),
  output: board,
});
const edit = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("addCard"),
    title,
    description: note,
    workspaceId: id.optional(),
  }),
  z.object({
    kind: z.literal("stage"),
    stageId: id.nullable(),
    name: title,
    instructions: note,
    assignment: assignment.nullable(),
    position: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("assign"),
    cardId: id,
    stageId: id,
    assignment: assignment.nullable(),
  }),
  z.object({
    kind: z.literal("move"),
    cardId: id,
    stageId: id,
    ref: z.string().trim().max(512),
    retry: z.boolean().default(false),
  }),
  z.object({ kind: z.literal("replace"), cardId: id, assignment }),
  z.object({ kind: z.literal("close"), cardId: id }),
]);
export type Edit = z.infer<typeof edit>;
export const editBoard = defineRpc({
  name: "board.edit",
  input: z.object({ id, revision: z.number().int(), edit }),
  output: board,
});

export const listCards = defineRpc({
  name: "board.cards.list",
  input: z.object({}),
  output: z.array(
    z.object({
      projectId: id,
      cardId: id,
      title,
      stage: title,
    }),
  ),
});
