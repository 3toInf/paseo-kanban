import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import type { PaseoApi } from "@getpaseo/client";
import { useState } from "react";
import { View } from "react-native";
import type { Assignment } from "../shared/board";
import { Button, Label, Row, pages } from "./ui";
export function AssignmentPicker({
  origin,
  value,
  change,
}: {
  origin: string;
  value: Assignment | null;
  change: (v: Assignment | null) => void;
}) {
  const api = usePaseo();
  const [host, setHost] = useState(value?.serverId || "");
  const [ws, setWs] = useState(value?.workspaceId || "");
  const [provider, setProvider] = useState("");
  const [mode, setMode] = useState(value?.target.kind || "new");
  const scope = async <T,>(fn: (remote: PaseoApi) => Promise<T>) => {
    const r = await api.hosts.client(host);
    try {
      return await fn(r);
    } finally {
      await r.dispose();
    }
  };
  const hosts = useQuery({
    queryKey: ["kanban-hosts", origin],
    queryFn: () => api.hosts.list(),
  });
  const spaces = useQuery({
    queryKey: ["kanban-ws", origin, host],
    enabled: !!host,
    queryFn: () =>
      scope((r) =>
        pages((cursor) => r.workspaces.list({ page: { cursor, limit: 100 } })),
      ),
  });
  const list = useQuery({
    queryKey: ["kanban-target", origin, host, ws, mode],
    enabled: !!ws,
    queryFn: () =>
      scope(async (r) =>
        mode === "new"
          ? (await r.providers.listAvailable()).providers
              .filter((p) => p.available)
              .map((p) => ({ id: p.provider, label: p.provider }))
          : (
              await pages((cursor) =>
                r.agents.list({ page: { cursor, limit: 100 } }),
              )
            )
              .map((x) => x.agent)
              .filter((a) => a.workspaceId === ws && !a.archivedAt)
              .map((a) => ({
                id: a.id,
                label: [a.title || a.id, a.provider, a.model, a.status]
                  .filter(Boolean)
                  .join(" · "),
              })),
      ),
  });
  const models = useQuery({
    queryKey: ["kanban-models", origin, host, ws, provider],
    enabled: !!provider && !!ws && mode === "new",
    queryFn: () =>
      scope(async (r) => {
        const w = r.workspaces.ref(ws);
        await w.refresh();
        const res = await r.providers.listModels(provider, {
          cwd: w.directory ?? undefined,
        });
        if (res.error) throw Error(res.error);
        return res.models?.filter((m) => m.isSelectable !== false) ?? [];
      }),
  });
  const choices = hosts.data
    ? [
        hosts.data.self,
        ...hosts.data.hosts.filter((h) => h.enabled && h.serverId),
      ]
    : [];
  return (
    <View style={{ gap: 6 }}>
      <Label strong>执行指派</Label>
      <Button
        label="清除指派"
        onPress={() => {
          setHost("");
          setWs("");
          setProvider("");
          change(null);
        }}
      />
      <Row>
        {choices.map(
          (h) =>
            h.serverId && (
              <Button
                key={h.serverId}
                label={h.label || h.serverId}
                selected={host === h.serverId}
                onPress={() => {
                  if (!h.serverId) return;
                  setHost(h.serverId);
                  setWs("");
                  setProvider("");
                  change(null);
                }}
              />
            ),
        )}
      </Row>
      <Row>
        {spaces.data?.map((w) => (
          <Button
            key={w.id}
            label={w.name}
            selected={ws === w.id}
            onPress={() => {
              setWs(w.id);
              setProvider("");
              change(null);
            }}
          />
        ))}
      </Row>
      {!!ws && (
        <Row>
          {(["new", "existing"] as const).map((k) => (
            <Button
              key={k}
              label={k === "new" ? "新建会话" : "已有会话"}
              selected={mode === k}
              onPress={() => {
                setMode(k);
                setProvider("");
                change(null);
              }}
            />
          ))}
        </Row>
      )}
      <Row>
        {list.data?.map((t) => (
          <Button
            key={t.id}
            label={t.label}
            selected={
              provider === t.id ||
              (value?.target.kind === "existing" &&
                value.target.agentId === t.id)
            }
            onPress={() => {
              if (mode === "existing")
                change({
                  serverId: host,
                  workspaceId: ws,
                  target: { kind: "existing", agentId: t.id },
                });
              else {
                setProvider(t.id);
                change(null);
              }
            }}
          />
        ))}
      </Row>
      <Row>
        {mode === "new" &&
          models.data?.map((m) => (
            <Button
              key={m.id}
              label={m.label}
              selected={
                value?.target.kind === "new" &&
                value.target.provider === `${provider}/${m.id}`
              }
              onPress={() =>
                change({
                  serverId: host,
                  workspaceId: ws,
                  target: { kind: "new", provider: `${provider}/${m.id}` },
                })
              }
            />
          ))}
      </Row>
      {value && (
        <Label>
          {value.serverId} · {value.workspaceId} ·{" "}
          {value.target.kind === "new"
            ? value.target.provider
            : value.target.agentId}
        </Label>
      )}
      {[hosts, spaces, list, models].map((q, i) =>
        q.error ? <Label key={i}>{q.error.message}</Label> : null,
      )}
    </View>
  );
}
