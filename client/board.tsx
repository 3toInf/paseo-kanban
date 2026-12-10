import { useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import {
  usePaseo,
  useRpc,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  openBoard,
  readBoard,
  editBoard,
  listCards,
  type Board,
  type Edit,
  type Assignment,
  type Card,
} from "../shared/board";
import { AssignmentPicker } from "./assignment";
import { Colors, useColors, Button, Field, Row, Label } from "./ui";
type Stage = Board["stages"][number];
type Save = (edit: Edit, done?: () => void) => void;
const states = {
  preparing: "准备中",
  sending: "派发中",
  running: "执行中",
  complete: "待确认",
  blocked: "阻塞",
  unknown: "待核实",
  closed: "已人工结束",
};
function EditorDialog({
  title,
  children,
  cancel,
  submit,
  action,
  valid,
  pending,
  error,
}: {
  title: string;
  children: ReactNode;
  cancel: () => void;
  submit: () => void;
  action: string;
  valid: boolean;
  pending: boolean;
  error?: string;
}) {
  const colors = useColors();
  return (
    <Modal
      title={title}
      open
      onOpenChange={(open) => {
        if (!open && !pending) cancel();
      }}
    >
      <Modal.Content
        scrollable={false}
        contentContainerStyle={{ flex: 1, padding: 16, gap: 12 }}
      >
        <Colors.Provider value={colors}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: 8 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {error && <Label>{error}</Label>}
          <Row>
            <Button label="取消" onPress={cancel} disabled={pending} />
            <Button
              label={pending ? "保存中…" : action}
              onPress={submit}
              disabled={pending || !valid}
            />
          </Row>
        </Colors.Provider>
      </Modal.Content>
    </Modal>
  );
}
function CardEditor({
  save,
  cancel,
  pending,
  error,
  projects,
}: {
  save: (
    edit: Extract<Edit, { kind: "addCard" }>,
    done: () => void,
    projectId?: string,
  ) => void;
  projects?: Map<string, string>;
  cancel: () => void;
  pending: boolean;
  error?: string;
}) {
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  return (
    <EditorDialog
      title="新建工作项"
      action="创建工作项"
      cancel={cancel}
      valid={!!title.trim() && (!projects || projects.has(projectId))}
      pending={pending}
      error={error}
      submit={() =>
        save(
          { kind: "addCard", title, description },
          cancel,
          projectId || undefined,
        )
      }
    >
      {projects && (
        <>
          <Label strong>所属项目</Label>
          <Row>
            {[...projects].map(([id, name]) => (
              <Button
                key={id}
                label={name}
                selected={projectId === id}
                disabled={pending}
                onPress={() => setProjectId(id)}
              />
            ))}
          </Row>
        </>
      )}
      <Field label="工作项标题" value={title} onChange={setTitle} />
      <Field
        label="描述与验收条件"
        value={description}
        onChange={setDescription}
        multi
      />
    </EditorDialog>
  );
}
function StageEditor({
  stage,
  board,
  origin,
  save,
  cancel,
  pending,
  error,
}: {
  stage?: Stage;
  board: Board;
  origin: string;
  save: Save;
  cancel: () => void;
  pending: boolean;
  error?: string;
}) {
  const [name, setName] = useState(stage?.name || "");
  const [instructions, setInstructions] = useState(stage?.instructions || "");
  const [assignment, setAssignment] = useState<Assignment | null>(
    stage?.assignment || null,
  );
  const [position, setPosition] = useState(
    String(stage ? board.stages.indexOf(stage) + 1 : board.stages.length + 1),
  );
  return (
    <EditorDialog
      title={stage ? "阶段设置" : "添加阶段列"}
      action="保存阶段"
      valid={
        !!name.trim() &&
        /^\d+$/.test(position) &&
        Number.isSafeInteger(Number(position)) &&
        Number(position) > 0
      }
      cancel={cancel}
      pending={pending}
      error={error}
      submit={() =>
        save(
          {
            kind: "stage",
            stageId: stage?.id ?? null,
            name,
            instructions,
            assignment,
            position: Number(position) - 1,
          },
          cancel,
        )
      }
    >
      <Field label="阶段名称" value={name} onChange={setName} />
      <Field
        label="阶段任务说明"
        value={instructions}
        onChange={setInstructions}
        multi
      />
      <Field
        label="列顺序（从 1 开始）"
        value={position}
        onChange={setPosition}
      />
      <AssignmentPicker
        origin={origin}
        value={assignment}
        change={setAssignment}
      />
    </EditorDialog>
  );
}
function Detail({
  card,
  board,
  origin,
  save,
  navigation,
}: {
  card: Card;
  board: Board;
  origin: string;
  save: Save;
  navigation: PluginSurfaceProps["navigation"];
}) {
  const [dest, setDest] = useState(card.stageId);
  const [ref, setRef] = useState("");
  const [pick, setPick] = useState(false);
  const stage = board.stages.find((s) => s.id === dest);
  const [chosen, setChosen] = useState<Assignment | null>(
    card.overrides[dest] || stage?.assignment || null,
  );
  if (!stage) return null;
  const last = card.runs.at(-1);
  const move = (retry: boolean) =>
    save(
      {
        kind: "move",
        cardId: card.id,
        stageId: dest,
        ref:
          ref.trim() ||
          (retry && last?.stageId === dest ? last.sha || last.ref : ""),
        retry,
      },
      () => setRef(""),
    );
  return (
    <View style={{ gap: 8 }}>
      <Label>{card.description}</Label>
      <Label strong>目标阶段</Label>
      <Row>
        {board.stages.map((s) => (
          <Button
            key={s.id}
            label={s.name}
            selected={s.id === dest}
            onPress={() => {
              setDest(s.id);
              setChosen(card.overrides[s.id] || s.assignment);
              setPick(false);
            }}
          />
        ))}
      </Row>
      <Field
        label="交接版本：SHA、分支或 PR #编号"
        value={ref}
        onChange={setRef}
      />
      <Row>
        <Button label="配置这张卡的 Agent" onPress={() => setPick(!pick)} />
        {dest !== card.stageId && (
          <Button label={`移到 ${stage.name}`} onPress={() => move(false)} />
        )}
        {dest === card.stageId &&
          ((last?.stageId !== dest &&
            !!(card.overrides[dest] || stage.assignment)) ||
            last?.status === "blocked" ||
            last?.status === "closed") && (
            <Button
              label={last?.stageId === dest ? "重试" : "启动本阶段"}
              onPress={() => move(true)}
            />
          )}
      </Row>
      {pick && (
        <>
          <AssignmentPicker origin={origin} value={chosen} change={setChosen} />
          <Row>
            <Button
              label={chosen ? "保存单卡指派" : "恢复阶段默认"}
              onPress={() =>
                save(
                  {
                    kind: "assign",
                    cardId: card.id,
                    stageId: dest,
                    assignment: chosen,
                  },
                  () => setPick(false),
                )
              }
            />
            {chosen && dest === card.stageId && last?.stageId === dest && (
              <Button
                label="交接给此 Agent"
                onPress={() =>
                  save(
                    { kind: "replace", cardId: card.id, assignment: chosen },
                    () => setPick(false),
                  )
                }
              />
            )}
          </Row>
        </>
      )}
      {card.replacement && (
        <Label>已登记换人，原任务结束后交接。可在原会话中停止任务。</Label>
      )}
      {card.runs
        .slice()
        .reverse()
        .map((r) => (
          <View key={r.id} style={{ gap: 3 }}>
            <Label strong>
              {r.stageName} · {states[r.status]}
            </Label>
            <Label>
              {r.assignment.serverId} · {r.model || r.agentId}
            </Label>
            <Label>
              {r.ref} {r.sha}
            </Label>
            {!!r.detail && <Label>{r.detail}</Label>}
            {navigation && (
              <Button
                label="打开 Agent 会话"
                onPress={() =>
                  navigation.openAgent({
                    serverId: r.assignment.serverId,
                    agentId: r.agentId,
                  })
                }
              />
            )}
            {r === last && r.status === "unknown" && (
              <Button
                label="已核实该任务结束"
                onPress={() => save({ kind: "close", cardId: card.id })}
              />
            )}
          </View>
        ))}
    </View>
  );
}
function BoardView({
  initial,
  initialCardId,
  view,
}: {
  initial: Board;
  initialCardId?: string;
  view: PluginSurfaceProps;
}) {
  const c = useColors();
  const queryClient = useQueryClient();
  const read = useRpc(readBoard);
  const edit = useRpc(editBoard);
  const key = ["kanban-board", view.host.id, initial.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => read({ id: initial.id }),
    initialData: initial,
    refetchInterval: 3500,
    retry: false,
  });
  const b = q.data;
  const mutation = useMutation({
    mutationFn: (e: Edit) => edit({ id: b.id, revision: b.revision, edit: e }),
    onSuccess: (next) => {
      queryClient.setQueryData<Board>(key, (old) =>
        old && old.revision > next.revision ? old : next,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ["kanban-all", view.host.id],
      });
      void q.refetch();
    },
  });
  const save: Save = (e, done) => {
    if (!mutation.isPending) mutation.mutate(e, { onSuccess: () => done?.() });
  };
  const [editor, setEditor] = useState<
    { kind: "card" } | { kind: "stage"; stageId?: string } | null
  >(null);
  const openEditor = (next: NonNullable<typeof editor>) => {
    mutation.reset();
    setEditor(next);
  };
  const closeEditor = () => setEditor(null);
  const [selected, setSelected] = useState(initialCardId ?? null);
  const [column, setColumn] = useState(
    initial.cards.find((card) => card.id === initialCardId)?.stageId ??
      "backlog",
  );
  const columns = view.layout.compact
    ? b.stages.filter((s) => s.id === column)
    : b.stages;
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Button
          label="新建工作项"
          disabled={!!editor || mutation.isPending}
          onPress={() => openEditor({ kind: "card" })}
        />
        <Button
          label="添加阶段列"
          disabled={!!editor || mutation.isPending}
          onPress={() => openEditor({ kind: "stage" })}
        />
      </Row>
      {editor?.kind === "card" && (
        <CardEditor
          save={save}
          cancel={closeEditor}
          pending={mutation.isPending}
          error={mutation.error?.message}
        />
      )}
      {editor?.kind === "stage" && (
        <StageEditor
          stage={b.stages.find((s) => s.id === editor.stageId)}
          board={b}
          origin={view.host.id}
          save={save}
          cancel={closeEditor}
          pending={mutation.isPending}
          error={mutation.error?.message}
        />
      )}
      {(q.error || (!editor && mutation.error)) && (
        <Label>{q.error?.message || mutation.error?.message}</Label>
      )}
      {view.layout.compact && (
        <Row>
          {b.stages.map((s) => (
            <Button
              key={s.id}
              label={s.name}
              selected={column === s.id}
              onPress={() => setColumn(s.id)}
            />
          ))}
        </Row>
      )}
      <ScrollView
        horizontal={!view.layout.compact}
        contentContainerStyle={{
          alignItems: "flex-start",
          gap: 12,
          flexDirection: view.layout.compact ? "column" : "row",
        }}
      >
        {columns.map((s) => (
          <View
            key={s.id}
            style={{
              width: view.layout.compact ? "100%" : 300,
              padding: 10,
              gap: 10,
              borderColor: c.border,
              borderWidth: 1,
              borderRadius: 8,
            }}
          >
            <Row>
              <Label strong>
                {s.name} ·{" "}
                {b.cards.filter((card) => card.stageId === s.id).length}
              </Label>
              <Button
                label="阶段设置"
                disabled={!!editor || mutation.isPending}
                onPress={() => openEditor({ kind: "stage", stageId: s.id })}
              />
            </Row>
            {b.cards
              .filter((card) => card.stageId === s.id)
              .map((card) => {
                const run = card.runs.at(-1);
                return (
                  <View
                    key={card.id}
                    style={{
                      padding: 8,
                      gap: 6,
                      borderWidth: 1,
                      borderRadius: 6,
                      borderColor: c.border,
                    }}
                  >
                    <Button
                      label={card.title}
                      onPress={() =>
                        setSelected(selected === card.id ? null : card.id)
                      }
                    />
                    {run?.stageId === s.id && (
                      <Label>
                        {states[run.status]} · {run.assignment.serverId} ·{" "}
                        {run.model || run.agentId}
                      </Label>
                    )}
                    {selected === card.id && (
                      <Detail
                        card={card}
                        board={b}
                        origin={view.host.id}
                        save={save}
                        navigation={view.navigation}
                      />
                    )}
                  </View>
                );
              })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
const defaultColumns = ["Backlog", "Todo", "Doing", "Review", "Test", "Done"];
function AllProjects({
  origin,
  compact,
  names,
  openCard,
}: {
  origin: string;
  compact: boolean;
  names: Map<string, string>;
  openCard: (projectId: string, cardId: string) => void;
}) {
  const colors = useColors();
  const [selected, setSelected] = useState("Backlog");
  const [creating, setCreating] = useState(false);
  const open = useRpc(openBoard);
  const edit = useRpc(editBoard);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async ({
      projectId,
      change,
    }: {
      projectId: string;
      change: Extract<Edit, { kind: "addCard" }>;
    }) => {
      const board = await open({ projectId });
      return edit({ id: board.id, revision: board.revision, edit: change });
    },
    onSuccess: (board) => {
      setSelected(
        board.stages.find((stage) => stage.id === "backlog")?.name ?? "Backlog",
      );
      void queryClient.invalidateQueries({
        queryKey: ["kanban-board", origin, board.id],
      });
    },
    onSettled: () => {
      void result.refetch();
    },
  });
  const list = useRpc(listCards);
  const result = useQuery({
    queryKey: ["kanban-all", origin],
    queryFn: () => list({}),
    refetchInterval: 3500,
  });
  const stages = new Map<string, NonNullable<typeof result.data>>();
  for (const stage of defaultColumns) stages.set(stage, []);
  for (const card of result.data ?? []) {
    if (!names.has(card.projectId)) continue;
    const cards = stages.get(card.stage) ?? [];
    cards.push(card);
    stages.set(card.stage, cards);
  }
  const activeStage = stages.has(selected) ? selected : "Backlog";
  const columns = compact
    ? [...stages].filter(([stage]) => stage === activeStage)
    : [...stages];
  return (
    <View style={{ gap: 12 }}>
      <Button
        label="新建工作项"
        disabled={!names.size || creating}
        onPress={() => {
          mutation.reset();
          setCreating(true);
        }}
      />
      {creating && (
        <CardEditor
          projects={names}
          cancel={() => setCreating(false)}
          pending={mutation.isPending}
          error={mutation.error?.message}
          save={(change, done, projectId) => {
            if (projectId)
              mutation.mutate({ projectId, change }, { onSuccess: done });
          }}
        />
      )}
      {result.error && <Label>{result.error.message}</Label>}
      {compact && (
        <Row>
          {[...stages.keys()].map((stage) => (
            <Button
              key={stage}
              label={stage}
              selected={stage === activeStage}
              onPress={() => setSelected(stage)}
            />
          ))}
        </Row>
      )}
      <ScrollView
        horizontal={!compact}
        contentContainerStyle={{
          gap: 12,
          alignItems: "flex-start",
          flexDirection: compact ? "column" : "row",
        }}
      >
        {columns.map(([stage, cards]) => (
          <View
            key={stage}
            style={{
              width: compact ? "100%" : 300,
              minHeight: 92,
              padding: 10,
              gap: 8,
              borderWidth: 1,
              borderRadius: 8,
              borderColor: colors.border,
            }}
          >
            <Label strong>
              {stage} · {cards.length}
            </Label>
            {cards.map((card) => (
              <Button
                key={card.cardId}
                label={`${card.title} · ${names.get(card.projectId)}`}
                onPress={() => openCard(card.projectId, card.cardId)}
              />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
export function Kanban(view: PluginSurfaceProps & { workspaceId?: string }) {
  const api = usePaseo();
  const open = useRpc(openBoard);
  const [mode, setMode] = useState<"project" | "all">("project");
  const [selection, select] = useState<{
    projectId: string;
    cardId?: string;
  }>();
  const projects = useQuery({
    queryKey: ["kanban-projects", view.host.id],
    enabled: !view.workspaceId,
    queryFn: async () =>
      (await api.projects.list()).projects
        .map((project) => ({
          id: project.projectId,
          name: project.projectCustomName || project.projectDisplayName,
          path: project.projectRootPath,
        }))
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name) || a.path.localeCompare(b.path),
        ),
  });
  const names = new Map(
    projects.data?.map((project) => [project.id, project.name]),
  );
  const projectId =
    selection && names.has(selection.projectId)
      ? selection.projectId
      : projects.data?.[0]?.id;
  const boardInput = view.workspaceId
    ? { workspaceId: view.workspaceId }
    : projectId
      ? { projectId }
      : null;
  const project = useQuery({
    queryKey: ["kanban-open", view.host.id, boardInput],
    enabled: !!boardInput && mode === "project",
    queryFn: () => {
      if (!boardInput) throw Error("请选择项目");
      return open(boardInput);
    },
  });
  return (
    <Colors.Provider value={view.theme.colors}>
      <ScrollView
        style={{ flex: 1, backgroundColor: view.theme.colors.surface0 }}
        contentContainerStyle={{ padding: 12, gap: 12 }}
      >
        {!view.workspaceId && (
          <>
            <Row>
              <Button
                label="按项目"
                selected={mode === "project"}
                onPress={() => setMode("project")}
              />
              <Button
                label="全部项目"
                selected={mode === "all"}
                onPress={() => setMode("all")}
              />
            </Row>
            {mode === "project" && (
              <Row>
                {projects.data?.map((p) => (
                  <Button
                    key={p.id}
                    label={
                      projects.data.filter((other) => other.name === p.name)
                        .length > 1
                        ? `${p.name} · ${p.path}`
                        : p.name
                    }
                    selected={projectId === p.id}
                    onPress={() => select({ projectId: p.id })}
                  />
                ))}
              </Row>
            )}
            {projects.data?.length === 0 && <Label>当前主机还没有项目。</Label>}
            {projects.error && <Label>{projects.error.message}</Label>}
          </>
        )}
        {mode === "all" && (
          <AllProjects
            origin={view.host.id}
            compact={view.layout.compact}
            names={names}
            openCard={(projectId, cardId) => {
              select({ projectId, cardId });
              setMode("project");
            }}
          />
        )}
        {mode === "project" && project.error && (
          <Label>{project.error.message}</Label>
        )}
        {mode === "project" && project.data && (
          <BoardView
            key={`${project.data.id}:${selection?.cardId ?? ""}`}
            initial={project.data}
            initialCardId={
              selection?.projectId === project.data.id
                ? selection.cardId
                : undefined
            }
            view={view}
          />
        )}
      </ScrollView>
    </Colors.Provider>
  );
}
