import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function preflight(overrides: Record<string, string> = {}, operation = "preflight") {
  const dir = mkdtempSync(join(tmpdir(), "preview-release-fixture-"));
  dirs.push(dir);
  const sha = "a".repeat(40);
  writeFileSync(join(dir, "package.json"), '{"version":"1.0.1"}');
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## 1.0.1\n\n- Example change.\n");
  writeFileSync(join(dir, "event.json"), JSON.stringify({pull_request:{number:7, merged:true,
    merge_commit_sha:sha, merged_by:{login:"example"}, base:{ref:"main"}, head:{ref:"changeset-release/main",repo:{full_name:"example/preview"}}}}));
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const args = process.argv.join(' '), sha = 'a'.repeat(40), fs = require('node:fs');
const state = process.env.FIXTURE_DIR + '/release.json';
if (args.includes('git/ref/heads/main')) console.log(process.env.MAIN_MOVED ? 'b'.repeat(40) : sha);
else if (args.includes('git/matching-refs/tags/')) console.log(JSON.stringify(process.env.TAG_COLLISION || fs.existsSync(state) ? [{ref:'refs/tags/v1.0.1',object:{type:'commit',sha:process.env.TAG_COLLISION ? 'b'.repeat(40) : sha}}] : []));
else if (args.includes('/compare/')) console.log(JSON.stringify({status:'ahead',files:JSON.parse(process.env.RECOVERY_FILES || '[]').map(filename => ({filename}))}));
else if (args.includes('/pulls/7')) console.log(JSON.stringify({number:7, merged:true, merge_commit_sha:sha, merged_by:{login:'example'}, base:{ref:'main'}, head:{ref:'changeset-release/main',repo:{full_name:'example/preview'}}}));
else if (args.includes('/comments?')) console.log(JSON.stringify([process.env.HAS_INTENT ? [{body:'preview-release-intent '+sha,user:{login:'github-actions[bot]'}}] : []]));
else if (args.includes('/releases?')) console.log(JSON.stringify([fs.existsSync(state) ? [JSON.parse(fs.readFileSync(state))] : []]));
else if (args.includes('/releases/tags/')) console.log(fs.readFileSync(state, 'utf8'));
else if (args.includes('release create')) { const file=process.argv[process.argv.indexOf('--notes-file')+1]; fs.writeFileSync(state,JSON.stringify({tag_name:'v1.0.1',draft:false,body:fs.readFileSync(file,'utf8')})); }
else process.exit(9);
`, {mode:0o755});
  writeFileSync(join(dir, "provider.mjs"), `globalThis.fetch = async url => Response.json({success:true,result:String(url).endsWith('/deployments') ? {deployments:[{versions:[{version_id:'fixture',percentage:100}]}]} : {annotations:{'workers/message': process.env.WRONG_ACTIVE ? 'other' : 'preview-release '+ 'a'.repeat(40)}}});`);
  const output = join(dir, "output");
  writeFileSync(output, "");
  const result = spawnSync(process.execPath, ["--import", join(dir, "provider.mjs"), resolve("scripts/release-state.mjs"), operation], {
    cwd:dir, encoding:"utf8", env:{...process.env,...overrides, PATH:dir + ":" + process.env.PATH,
      GITHUB_REPOSITORY:"example/preview", GITHUB_REPOSITORY_OWNER:"example", GITHUB_EVENT_PATH:join(dir,"event.json"), GITHUB_OUTPUT:output,
      CLOUDFLARE_ACCOUNT_ID:"fixture", CLOUDFLARE_API_TOKEN:"fixture", FIXTURE_DIR:dir, RUNNER_TEMP:dir, GITHUB_STEP_SUMMARY:join(dir,"summary")},
  });
  return {result, output:readFileSync(output, "utf8")};
}

describe("release recovery", () => {
  it("uploads a new candidate and completes a confirmed upload without reuploading", () => {
    expect(preflight().output).toBe("action=upload\n");
    expect(preflight({HAS_INTENT:"1"}).output).toBe("action=verify\n");
    expect(preflight({HAS_INTENT:"1",MAIN_MOVED:"1"}).output).toBe("action=verify\n");
  });
  it("stops on an uncertain upload, a conflicting tag or an advanced main", () => {
    const cases: Record<string, string>[] = [{HAS_INTENT:"1",WRONG_ACTIVE:"1"},{TAG_COLLISION:"1"},{MAIN_MOVED:"1"}];
    for (const flags of cases) {
      const {result} = preflight(flags);
      expect(result.status).not.toBe(0);
    }
  });
  it("creates and reads back the tag and release for a confirmed upload", () => {
    const {result} = preflight({HAS_INTENT:"1"}, "record");
    expect(result.status, result.stderr).toBe(0);
  });

  it("allows a manual recovery after release-only fixes but rejects product changes", () => {
    const recovery = { MAIN_MOVED:"1", GITHUB_EVENT_NAME:"workflow_dispatch", RELEASE_PR_NUMBER:"7", RELEASE_SHA:"a".repeat(40) };
    expect(preflight({...recovery, RECOVERY_FILES:JSON.stringify([".github/workflows/release.yml"])}).output).toBe("action=upload\n");
    expect(preflight({...recovery, RECOVERY_FILES:JSON.stringify(["src/index.ts"])}).result.status).not.toBe(0);
    expect(preflight({...recovery, RELEASE_SHA:"b".repeat(40)}).result.status).not.toBe(0);
  });
});
