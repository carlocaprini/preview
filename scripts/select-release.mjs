import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const env = process.env;
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('Run releases from main.');
const endpoint = env.GITHUB_EVENT_NAME === 'push'
  ? `repos/${env.GITHUB_REPOSITORY}/commits/${env.GITHUB_SHA}/pulls?per_page=100`
  : env.GITHUB_EVENT_NAME === 'workflow_dispatch'
    ? `repos/${env.GITHUB_REPOSITORY}/pulls?state=closed&base=main&per_page=100`
    : null;
if (!endpoint) throw new Error('Unsupported release event.');
const pulls = JSON.parse(gh('api', '--paginate', '--slurp', endpoint)).flat();
const candidates = pulls.filter((pr) => pr.merged_at && pr.base?.ref === 'main' &&
  pr.head?.ref === 'changeset-release/main' && pr.head?.repo?.full_name === env.GITHUB_REPOSITORY &&
  Number.isSafeInteger(pr.number) && pr.number > 0);
candidates.sort((a, b) => b.merged_at.localeCompare(a.merged_at));
const pr = candidates.map((candidate) =>
  JSON.parse(gh('api', `repos/${env.GITHUB_REPOSITORY}/pulls/${candidate.number}`)),
).find((candidate) => candidate.merged && candidate.merged_by?.login === env.GITHUB_REPOSITORY_OWNER &&
  /^[a-f0-9]{40}$/.test(candidate.merge_commit_sha ?? '') &&
  (env.GITHUB_EVENT_NAME !== 'push' || candidate.merge_commit_sha === env.GITHUB_SHA));
if (!pr) {
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') throw new Error('No merged version PR found.');
  appendFileSync(env.GITHUB_OUTPUT, 'release_sha=\n');
} else {
  if (!Number.isSafeInteger(pr.number) || pr.number <= 0) throw new Error('Invalid version PR number.');
  appendFileSync(env.GITHUB_OUTPUT, `release_sha=${pr.merge_commit_sha}\nrelease_pr=${pr.number}\n`);
}
