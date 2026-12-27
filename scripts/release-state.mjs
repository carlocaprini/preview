import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const env = process.env;
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const fail = (message) => { throw new Error(message); };
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
const api = (path) => JSON.parse(gh('api', `repos/${env.GITHUB_REPOSITORY}/${path}`));
const pr = env.RELEASE_PR_NUMBER
  ? (/^[1-9]\d*$/.test(env.RELEASE_PR_NUMBER) ? api(`pulls/${env.RELEASE_PR_NUMBER}`) : fail('Invalid release PR number.'))
  : JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request;
const sha = pr?.merge_commit_sha;
if (env.RELEASE_SHA && env.RELEASE_SHA !== sha) fail('Release commit does not match the selected PR.');
if (!pr?.merged || pr.base?.ref !== 'main' || pr.head?.ref !== 'changeset-release/main' ||
    pr.head?.repo?.full_name !== env.GITHUB_REPOSITORY || pr.merged_by?.login !== env.GITHUB_REPOSITORY_OWNER ||
    !/^[a-f0-9]{40}$/.test(sha ?? '') ||
    !/^\d+\.\d+\.\d+$/.test(version)) fail('Expected a merged internal version PR.');
function verifyMain(allowHistorical = false) {
  const main = gh('api', `repos/${env.GITHUB_REPOSITORY}/git/ref/heads/main`, '--jq', '.object.sha');
  if (main === sha) return;
  const comparison = api(`compare/${sha}...${main}`);
  const recoveryFiles = new Set([
    '.github/workflows/release.yml', 'scripts/select-release.mjs',
    'scripts/release-state.mjs', 'tests/release-state.test.ts',
    'tests/select-release.test.ts', 'docs/releases.md',
  ]);
  const recoveryOnly = env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    Array.isArray(comparison.files) && comparison.files.length > 0 && comparison.files.length < 300 &&
    comparison.files.every((file) => recoveryFiles.has(file.filename));
  if (comparison.status !== 'ahead' || (!allowHistorical && !recoveryOnly))
    fail('Main has moved since this version was merged. Inspect the release state before retrying.');
}
const marker = `preview-release-intent ${sha}`;
const comments = () => JSON.parse(gh('api', '--paginate', '--slurp', `repos/${env.GITHUB_REPOSITORY}/issues/${pr.number}/comments?per_page=100`)).flat();
const hasIntent = () => comments().some((comment) => comment.body === marker && comment.user?.login === 'github-actions[bot]');
const cf = async (path) => {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/workers/scripts/preview/${path}`, {
    headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
  });
  const data = await response.json();
  if (!response.ok || !data.success) fail('Cloudflare deployment state cannot be verified.');
  return data.result;
};
async function activeIsCandidate() {
  const deployments = await cf('deployments');
  const versions = deployments.deployments?.[0]?.versions;
  if (!Array.isArray(versions) || versions.length !== 1 || versions[0].percentage !== 100 || !versions[0].version_id)
    fail('The active Worker deployment is ambiguous. Inspect Cloudflare before retrying.');
  const info = await cf(`versions/${encodeURIComponent(versions[0].version_id)}`);
  return info.annotations?.['workers/message'] === `preview-release ${sha}`;
}
function tagCheck() {
  const refs = JSON.parse(gh('api', `repos/${env.GITHUB_REPOSITORY}/git/matching-refs/tags/v${version}`));
  const ref = refs.find((item) => item.ref === `refs/tags/v${version}`);
  if (ref && (ref.object.type !== 'commit' || ref.object.sha !== sha))
    fail('This version tag already points elsewhere. Reconcile it before continuing.');
  return Boolean(ref);
}
switch (process.argv[2]) {
  case 'preflight': {
    const tagExists = tagCheck();
    let action = 'upload';
    const attempted = hasIntent();
    verifyMain(attempted);
    if (attempted) {
      if (!await activeIsCandidate()) fail('An upload was attempted but is not confirmed active. Inspect Cloudflare before retrying.');
      action = 'verify';
    } else if (tagExists) fail('The version tag exists without an upload record. Inspect the release before continuing.');
    appendFileSync(env.GITHUB_OUTPUT, `action=${action}\n`);
    break;
  }
  case 'intent':
    verifyMain();
    if (hasIntent()) fail('Upload was already attempted; inspect the run.');
    gh('api', '--method', 'POST', `repos/${env.GITHUB_REPOSITORY}/issues/${pr.number}/comments`, '-f', `body=${marker}`);
    if (!hasIntent()) fail('Could not confirm the upload marker.');
    break;
  case 'active':
    verifyMain(true);
    if (!hasIntent()) fail('Missing upload record.');
    if (!await activeIsCandidate()) fail('The deployed Worker does not match this release.');
    break;
  case 'record': {
    verifyMain(true);
    if (!hasIntent()) fail('Missing upload record.');
    if (!await activeIsCandidate()) fail('The deployed Worker changed before the release record.');
    const tag = `v${version}`;
    const sections = readFileSync('CHANGELOG.md', 'utf8').replaceAll('\r\n', '\n').split(/^## /m).slice(1);
    const selected = sections.filter((section) => section.split('\n', 1)[0].trim() === version);
    if (selected.length !== 1) fail('Missing or duplicate version notes.');
    const notes = `## ${selected[0].trim()}\n`;
    writeFileSync(`${env.RUNNER_TEMP}/preview-release-notes.md`, notes);
    tagCheck();
    const releases = JSON.parse(gh('api', '--paginate', '--slurp', `repos/${env.GITHUB_REPOSITORY}/releases?per_page=100`)).flat();
    const existing = releases.find((item) => item.tag_name === tag);
    if (existing) {
      if (existing.draft || !tagCheck() || existing.body?.trim() !== notes.trim()) fail('Existing release needs reconciliation.');
    } else gh('release', 'create', tag, '--target', sha, '--title', tag, '--notes-file', `${env.RUNNER_TEMP}/preview-release-notes.md`);
    const published = api(`releases/tags/${tag}`);
    if (!tagCheck() || published.draft || published.tag_name !== tag || published.body?.trim() !== notes.trim())
      fail('Release or tag could not be verified after creation.');
    appendFileSync(env.GITHUB_STEP_SUMMARY, `Published ${tag}: https://github.com/${env.GITHUB_REPOSITORY}/releases/tag/${tag}\n`);
    break;
  }
  default: fail('Unknown release operation.');
}
