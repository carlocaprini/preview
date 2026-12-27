# Releases

Functional pull requests merge to `main` without publishing. Add a Changeset for
release-relevant changes. Put each short user-facing sentence between
`<!-- novita -->` and `<!-- /novita -->`; other technical details remain in the
changelog and GitHub Release. Edit the Changeset itself if the draft notes need
correction, so later regeneration preserves it.

The **Prepare version** workflow creates or updates the version PR. In GitHub,
open it, mark it Ready, approve workflows if GitHub asks, check the notes and CI,
and merge. The resulting push to `main` starts **Publish version**, which
publishes only when that commit is the merge of the version PR. Other pushes
do not deploy. A successful deployment is verified before its tag and GitHub
Release are created.

If a version PR was not prepared, correct the problem reported by Actions, then
open **Actions → Prepare version → Run workflow**, leave `main` selected, and
run it. This only prepares the PR; it does not deploy. If publication fails,
open its run. To retry, open **Actions → Publish version → Run workflow**, leave
`main` selected and run it without inputs. It selects the latest merged version
PR and publishes that exact commit, not later product changes. If `main` has
advanced before upload, it stops unless the only intervening changes are fixes
to the release workflow itself. If the run says an upload was attempted but
cannot confirm the active Worker, inspect Cloudflare first; do not retry an
uncertain upload blindly. A confirmed active candidate can be verified again and
have missing release records completed.

## Transition from deployment on every main push

Before merging the transition PR, disable **Deploy production** in GitHub
Actions. Disabling it does not cancel queued or running jobs: wait for active
jobs to finish and cancel queued jobs, then check again that none remain before
merging. Keep CI enabled. In repository Actions settings, allow Actions to create
pull requests. The transition PR removes the old workflow and adds a separate
publisher; it does not deploy. Functional PRs that need release should include
an appropriate changeset. Do not merge the version PR until its checks pass.
