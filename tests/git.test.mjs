import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { resolveRevision } from "../server/git.ts";
test("published branch and PR pin a commit even when the branch later advances", async () => {
  const root = mkdtempSync(join(tmpdir(), "kanban-git-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "qa");
  git("config", "user.email", "qa@example.invalid");
  git("commit", "--allow-empty", "-qm", "one");
  git("remote", "add", "origin", root);
  const sha = git("rev-parse", "HEAD");
  git("update-ref", "refs/pull/2/head", sha);
  assert.equal(await resolveRevision(root, "main"), sha);
  assert.equal(await resolveRevision(root, "#2"), sha);
  git("commit", "--allow-empty", "-qm", "two");
  assert.equal(await resolveRevision(root, sha), sha);
  assert.notEqual(await resolveRevision(root, "main"), sha);
  await assert.rejects(resolveRevision(root, "--upload-pack=x"));
});
