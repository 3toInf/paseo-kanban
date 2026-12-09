import { useState } from "react";
import { ScrollView, View } from "react-native";
import {
  usePaseo,
  useRpc,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  openBoard,
  readBoard,
  editBoard,
  type Board,
  type Edit,
  type Assignment,
  type Card,
} from "../shared/board";
import { AssignmentPicker } from "./assignment";
import { Colors, useColors, Button, Field, Row, Label, pages } from "./ui";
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
function StageEditor({
  stage,
  board,
  origin,
  save,
}: {
  stage?: Stage;
  board: Board;
  origin: string;
  save: Save;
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
    <View style={{ gap: 8 }}>
      <Field label="阶段名称" value={name} onChange={setName} />
      <Field
        label="阶段任务说明"
        multi
        value={instructions}
        onChange={setInstructions}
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
      <Button
        label="保存阶段"
        disabled={
          !name.trim() || !/^\d+$/.test(position) || Number(position) < 1
        }
        onPress={() =>
          save({
            kind: "stage",
            stageId: stage?.id || null,
            name,
            instructions,
            assignment,
            position: Number(position) - 1,
          })
        }
      />
    </View>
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
      <Label>主 workspace · {card.workspaceId}</Label>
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
  workspaceId,
  view,
}: {
  initial: Board;
  workspaceId: string;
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
      void q.refetch();
    },
  });
  const save: Save = (e, done) => {
    if (!mutation.isPending) mutation.mutate(e, { onSuccess: () => done?.() });
  };
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [config, setConfig] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [column, setColumn] = useState("backlog");
  const columns = view.layout.compact
    ? b.stages.filter((s) => s.id === column)
    : b.stages;
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Button label="新建工作项" onPress={() => setAdding(!adding)} />
        <Button
          label="添加阶段"
          onPress={() => setConfig(config === "+" ? null : "+")}
        />
      </Row>
      {adding && (
        <View style={{ gap: 6 }}>
          <Field label="工作项标题" value={title} onChange={setTitle} />
          <Field label="描述与验收条件" value={desc} multi onChange={setDesc} />
          <Button
            label="创建工作项"
            disabled={!title.trim() || mutation.isPending}
            onPress={() =>
              save(
                { kind: "addCard", title, description: desc, workspaceId },
                () => {
                  setTitle("");
                  setDesc("");
                  setAdding(false);
                },
              )
            }
          />
        </View>
      )}
      {config === "+" && (
        <StageEditor
          board={b}
          origin={view.host.id}
          save={(e) => save(e, () => setConfig(null))}
        />
      )}
      {(q.error || mutation.error) && (
        <Label>{(q.error || mutation.error)?.message}</Label>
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
                onPress={() => setConfig(config === s.id ? null : s.id)}
              />
            </Row>
            {config === s.id && (
              <StageEditor
                stage={s}
                board={b}
                origin={view.host.id}
                save={(e) => save(e, () => setConfig(null))}
              />
            )}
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
export function Kanban(view: PluginSurfaceProps & { workspaceId?: string }) {
  const api = usePaseo();
  const open = useRpc(openBoard);
  const [selected, select] = useState("");
  const workspaceId = view.workspaceId || selected;
  const spaces = useQuery({
    queryKey: ["kanban-local", view.host.id],
    enabled: !view.workspaceId,
    queryFn: () =>
      pages((cursor) => api.workspaces.list({ page: { cursor, limit: 100 } })),
  });
  const project = useQuery({
    queryKey: ["kanban-open", view.host.id, workspaceId],
    enabled: !!workspaceId,
    queryFn: () => open({ workspaceId }),
  });
  return (
    <Colors.Provider value={view.theme.colors}>
      <ScrollView
        style={{ flex: 1, backgroundColor: view.theme.colors.surface0 }}
        contentContainerStyle={{ padding: 12, gap: 12 }}
      >
        {!view.workspaceId && (
          <>
            <Label strong>选择项目 workspace</Label>
            <Row>
              {spaces.data?.map((w) => (
                <Button
                  key={w.id}
                  label={`${w.projectDisplayName} / ${w.name}`}
                  selected={workspaceId === w.id}
                  onPress={() => select(w.id)}
                />
              ))}
            </Row>
            {spaces.data?.length === 0 && (
              <Label>当前主机还没有 workspace。</Label>
            )}
          </>
        )}
        {(project.error || spaces.error) && (
          <Label>{(project.error || spaces.error)?.message}</Label>
        )}
        {project.data && (
          <BoardView
            key={project.data.id}
            initial={project.data}
            workspaceId={workspaceId}
            view={view}
          />
        )}
      </ScrollView>
    </Colors.Provider>
  );
}
