import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const fullSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
export async function resolveRevision(cwd: string, input: string) {
  const git = async (...args: string[]) =>
    (
      await exec("git", args, {
        cwd,
        timeout: 12000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      })
    ).stdout.trim();
  if (fullSha.test(input)) return input.toLowerCase();
  if (!input) return await git("rev-parse", "--verify", "HEAD^{commit}");
  const pr = /^(?:#|PR\s*#?)([1-9]\d*)$/i.exec(input);
  let ref: string;
  if (pr) ref = `refs/pull/${pr[1]}/head`;
  else {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(input))
      throw Error("请输入 commit SHA、分支名或 PR #编号");
    ref = input.startsWith("refs/heads/") ? input : `refs/heads/${input}`;
    await git("check-ref-format", ref);
  }
  const result = await git("ls-remote", "--exit-code", "--refs", "origin", ref);
  const [sha, name] = result.split(/\s+/);
  if (!fullSha.test(sha) || name !== ref)
    throw Error("origin 上找不到指定版本");
  return sha;
}
// Keep the terminal alive until its owner captures the result or the watchdog expires.
const probe = `const {execFileSync}=require('node:child_process');const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();try{console.log('KANBAN_HEAD '+git('rev-parse','--verify','HEAD^{commit}')+' '+(git('status','--porcelain')?'dirty':'clean'))}catch{console.log('KANBAN_ERROR git unavailable')}setTimeout(()=>{},20000)`;
export async function verifyCheckout(
  terminals: import("@getpaseo/client").PaseoWorkspaceTerminalActions,
  sha: string,
) {
  const terminal = await terminals.create({
    name: "Kanban · Git",
    command: "node",
    args: ["-e", probe],
    size: { cols: 160, rows: 8 },
  });
  try {
    for (let attempt = 0; attempt < 35; attempt++) {
      const capture = await terminal.capture({ stripAnsi: true });
      const output = capture.lines.join("\n");
      if (output.includes("KANBAN_ERROR"))
        throw Error("目标 workspace 无法读取 Git HEAD");
      const match = /KANBAN_HEAD ([a-f0-9]{40,64}) (clean|dirty)/.exec(output);
      if (match) {
        if (match[1] !== sha || match[2] !== "clean")
          throw Error(
            "请在目标 workspace 准备干净的 " +
              sha +
              "；当前 " +
              match[1] +
              " (" +
              match[2] +
              ")",
          );
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw Error("目标 workspace 的 Git 检查超时");
  } finally {
    await terminal.kill().catch(() => {});
  }
}

export async function sourceDirectory(
  api: import("@getpaseo/client").PaseoApi,
  projectId: string,
  workspaceId?: string,
) {
  if (workspaceId) {
    const workspace = api.workspaces.ref(workspaceId);
    await workspace.refresh();
    if (workspace.projectId === projectId && workspace.directory)
      return workspace.directory;
    throw Error("原工作项的代码 workspace 已不可用");
  }
  const { projects } = await api.projects.list();
  const project = projects.find((entry) => entry.projectId === projectId);
  if (!project?.projectRootPath) throw Error("项目目录已不可用");
  return project.projectRootPath;
}
