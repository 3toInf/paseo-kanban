// Integration fixture for the server distributed with @getpaseo/cli 0.19.1.
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import assert from "node:assert/strict";
import { createHostClient } from "@getpaseo/client/node";
import { createPaseoApi } from "@getpaseo/client";
import contribute from "../index.server.ts";
const cliRoot = join(
  execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(),
  "@getpaseo/cli",
);

const serverRoot = join(
  cliRoot,
  "node_modules/@getpaseo/server/dist/server/server/test-utils",
);
const { createTestPaseoDaemon } = await import(
  join(serverRoot, "paseo-daemon.js")
);
const root = await mkdtemp(join(tmpdir(), "kanban-2hosts-"));
process.env.PASEO_HOME = join(root, "kanban");
const cleanup = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function wait(fn) {
  let value;
  for (let i = 0; i < 90; i++) {
    value = await fn();
    if (value) return value;
    await pause(350);
  }
  throw Error("Timed out waiting for daemon state");
}
try {
  const git = (cwd, ...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const aDir = join(root, "a");
  const bDir = join(root, "b");
  await mkdir(aDir);
  git(aDir, "init", "-qb", "main");
  git(aDir, "config", "user.name", "Kanban QA");
  git(aDir, "config", "user.email", "qa@example.invalid");
  git(aDir, "commit", "--allow-empty", "-qm", "one");
  git(aDir, "clone", "-q", aDir, bDir);
  git(aDir, "remote", "add", "origin", aDir);
  const sha = git(aDir, "rev-parse", "HEAD");
  git(aDir, "update-ref", "refs/pull/2/head", sha);
  const a = await createTestPaseoDaemon({
    daemonVersion: "0.19.1",
    relayEnabled: false,
  });
  cleanup.push(a.close);
  const { createTestAgentClients } = await import(
    join(serverRoot, "fake-agent-client.js")
  );
  let releaseReview;
  const gate = new Promise((r) => {
    releaseReview = r;
  });
  const agentClients = createTestAgentClients({
    beforeTurnComplete: () => gate,
  });
  const b = await createTestPaseoDaemon({
    daemonVersion: "0.19.1",
    relayEnabled: false,
    agentClients,
  });
  cleanup.push(b.close);
  const client = createHostClient(`127.0.0.1:${a.port}`, {
    clientId: crypto.randomUUID(),
  });
  await client.connect();
  const api = createPaseoApi(client);
  cleanup.push(async () => {
    await api.dispose();
    await client.close();
  });
  await api.hosts.add({ connection: `127.0.0.1:${b.port}`, label: "B" });
  const hosts = await wait(async () => {
    const d = await api.hosts.list();
    return d.hosts[0]?.status === "online" && d;
  });
  const remoteId = hosts.hosts[0].serverId;
  const dest = await api.hosts.client(remoteId);
  cleanup.push(() => dest.dispose());
  const wa = await api.workspaces.open(aDir);
  const wb = await dest.workspaces.open(bDir);
  const reviewer = await wb.agents.create({
    config: { provider: "claude/test-model" },
    title: "Kanban reviewer",
  });
  const handlers = new Map();
  const stop = contribute({
    handle(contract, fn) {
      handlers.set(contract.name, (input) =>
        fn(contract.input.parse(input), { paseo: api }),
      );
    },
  });
  cleanup.push(stop);
  const open = handlers.get("board.open"),
    edit = handlers.get("board.edit"),
    read = handlers.get("board.read");
  await wa.refresh();
  let board = await open({ projectId: wa.projectId });
  assert.equal((await open({ workspaceId: wa.id })).id, board.id);
  const act = async (change) => {
    board = await edit({
      id: board.id,
      revision: board.revision,
      edit: change,
    });
  };
  const targets = {
    doing: {
      serverId: hosts.self.serverId,
      workspaceId: wa.id,
      target: { kind: "new", provider: "codex/test-model" },
    },
    review: {
      serverId: remoteId,
      workspaceId: wb.id,
      target: { kind: "existing", agentId: reviewer.id },
    },
    test: {
      serverId: remoteId,
      workspaceId: wb.id,
      target: { kind: "new", provider: "codex/test-model" },
    },
  };
  for (const [id, assignment] of Object.entries(targets)) {
    await act({
      kind: "stage",
      stageId: id,
      name: id,
      instructions: "Report the verification result.",
      assignment,
      position: board.stages.findIndex((s) => s.id === id),
    });
  }
  await act({
    kind: "addCard",
    title: "Checkout verification",
    description: "Verify HEAD",
  });
  const cardId = board.cards[0].id;
  for (const [stageId, ref] of [
    ["doing", "main"],
    ["review", "PR #2"],
    ["test", ""],
  ]) {
    if (stageId === "test") {
      git(aDir, "commit", "--allow-empty", "-qm", "later");
      git(
        aDir,
        "update-ref",
        "refs/pull/2/head",
        git(aDir, "rev-parse", "HEAD"),
      );
      await api.hosts.update(hosts.hosts[0].registrationId, { enabled: false });
    }
    const stale = board.revision;
    await act({ kind: "move", stageId, cardId, ref });
    await assert.rejects(
      edit({
        id: board.id,
        revision: stale,
        edit: { kind: "move", stageId, cardId, ref },
      }),
    );
    const current = () => board.cards[0].runs.at(-1);
    console.log(stageId, current().status, current().sha, current().detail);
    if (stageId === "review") {
      await wait(async () => {
        board = await read({ id: board.id });
        return current().status === "running";
      });
      assert.equal(current().agentId, reviewer.id);
      await act({ kind: "replace", cardId, assignment: targets.test });
      assert.equal(board.cards[0].runs.length, 2);
      releaseReview();
      await wait(async () => {
        board = await read({ id: board.id });
        return board.cards[0].runs.length === 3;
      });
      assert.notEqual(current().agentId, reviewer.id);
    }
    if (stageId === "test") {
      await wait(async () => {
        board = await read({ id: board.id });
        return current().status === "blocked";
      });
      await api.hosts.update(hosts.hosts[0].registrationId, { enabled: true });
      await wait(
        async () => (await api.hosts.list()).hosts[0].status === "online",
      );
      await act({
        kind: "move",
        stageId,
        cardId,
        ref: current().sha || current().ref,
        retry: true,
      });
    }
    await wait(async () => {
      board = await read({ id: board.id });
      const r = current();
      if (r.status === "blocked" || r.status === "unknown")
        throw Error(`${stageId}: ${r.detail}`);
      return r.status === "complete";
    });
    assert.equal(current().sha, sha);
  }
  assert.equal(board.cards[0].runs.length, 5);
  console.log(
    "PASS: two daemon IDs, five attempts, offline retry, handoff during a run, pinned PR after update, duplicate edit rejected",
  );
} finally {
  for (const close of cleanup.reverse()) await close();
  await rm(root, { recursive: true, force: true });
}
process.exit(0);
