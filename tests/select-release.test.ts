import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, {recursive:true, force:true})));
function select(event: string, options: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "preview-select-fixture-"));
  dirs.push(dir);
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const sha = 'a'.repeat(40);
const pr = {number:7,merged:true,merged_at:'2026-01-01T00:00:00Z',merge_commit_sha:sha,
  merged_by:{login:'example'},base:{ref:'main'},head:{ref:process.env.HEAD_REF || 'changeset-release/main',repo:{full_name:'example/preview'}}};
console.log(JSON.stringify(process.argv.join(' ').includes('/pulls/7') ? pr : [[pr]]));
`, {mode:0o755});
  const output = join(dir, "output");
  writeFileSync(output, "");
  const result = spawnSync(process.execPath, [resolve("scripts/select-release.mjs")], {
    cwd:dir, encoding:"utf8", env:{...process.env,...options,PATH:dir+":"+process.env.PATH,
      GITHUB_REPOSITORY:"example/preview",GITHUB_REPOSITORY_OWNER:"example",GITHUB_REF:"refs/heads/main",
      GITHUB_SHA:options.GITHUB_SHA ?? "a".repeat(40),GITHUB_EVENT_NAME:event,GITHUB_OUTPUT:output},
  });
  return {result, output:readFileSync(output,"utf8")};
}

describe("select a version release", () => {
  it("selects the merged version PR for a matching main push and manual recovery", () => {
    for (const event of ["push","workflow_dispatch"]) {
      const {result,output} = select(event);
      expect(result.status,result.stderr).toBe(0);
      expect(output).toBe(`release_sha=${"a".repeat(40)}\nrelease_pr=7\n`);
    }
  });
  it("does not publish an ordinary main push", () => {
    expect(select("push",{GITHUB_SHA:"b".repeat(40)}).output).toBe("release_sha=\n");
    expect(select("push",{HEAD_REF:"feature"}).output).toBe("release_sha=\n");
  });
});
