# Review an installation upgrade

Review an exact upstream revision on a disposable worktree of your adapted
fork. Keep the live Worker, D1 and project identifiers. Save the [backup,
source revision and access roster](backup-and-restore.md) before changing
anything.

## Compare both versions with your last adopted seed

In the adapted checkout, add the seed as `upstream` once. Fetch without
updating your local branch. Record the last upstream SHA you previously
accepted and choose the exact commit or release tag you intend to adopt.
When the baseline was never recorded and the fork shares seed history,
inspect `git merge-base HEAD "$target"` before using it as your baseline.

```sh
git remote add upstream https://github.com/just-every/run-terrace.git
git fetch upstream --tags
# Replace these example tags with the previously accepted and proposed revisions.
base=$(git rev-parse v0.1.5^{commit})
target=$(git rev-parse v0.1.7^{commit})
git merge-base --is-ancestor "$base" HEAD
git merge-base --is-ancestor "$base" "$target"
git diff --name-status "$base"..HEAD
git diff --name-status "$base".."$target"
git merge-tree --write-tree HEAD "$target"
```

Stop if either ancestor check fails and identify the common baseline. The
last command previews Git’s merge and lists any conflicts without changing a
working tree. Review cleanly merged paths too. A new default may change
behaviour even if your source files merge cleanly.

| Area | What to preserve or review |
| --- | --- |
| Owner-owned example or extension directory | Review its files and keep its data/configuration instructions. |
| Brands, copy and other shared source edits | Retain your intentional values and upstream schema or renderer changes. |
| Dependencies and configuration | Review the new pinned Node, RER and package-manager requirements, release notes and provider inputs. Preserve private settings outside Git. |
| Migrations | Review filenames and bytes on both sides. Preserve migrations already applied to your installation. If both sides claimed an existing name or order, resolve the change in a new forward migration and verify from a restored installation. |
| Generated views and source lock | Resolve the input files first. Never hand-edit acceptance or claim views. Preserve deliberate owner contract clauses and judgment history. Rebuild the declared generated files before testing. |

## Restore, merge and verify

1. Create a detached review worktree at the adapted source SHA. Follow
   [Create a separate restore installation](backup-and-restore.md#create-a-separate-restore-installation),
   using a directory named `../terrace-review`. Restore into it and record
   the checks from [Verify the fresh installation](backup-and-restore.md#verify-the-fresh-installation)
   as your baseline.
2. Stop that review instance with `rer dev --stop`. From the review checkout,
   merge the same target SHA you compared. The following commands leave the
   merge open for review.

   ```sh
   git merge --no-commit --no-ff "$target"
   git status --short
   git diff --name-only --diff-filter=U
   ```

   Resolve source conflicts individually. If a generated view conflicts,
   use a valid input copy from the chosen side and regenerate from the
   resolved contract. The incremental contract generator also retains legacy
   entries that have no generated projection, so review those entries against
   both parents before committing. Stage intentional paths, then run the
   lock command last and stage its result.

   ```sh
   # Run the contract generator when its inputs or generated views changed.
   node scripts/contract-docs.mjs write
   node scripts/contract-docs.mjs check
   node scripts/edition-authoring/cli.mjs lock
   node scripts/edition-authoring/cli.mjs check
   git add sources.lock.json
   git diff --cached --check
   ```

   Review the staged merge and commit it locally. If the merge cannot be
   reconciled, `git merge --abort` in this disposable checkout returns it to
   the review baseline.
3. Run `rer dev` in the review checkout to apply forward migrations to the
   restored data. Check both the owner’s and scoped teammate’s journeys.
   Compare records, a custom report CSV, original file checksums and workflow
   state with the pre-merge evidence. Stop dev, run `rer verify`, then make a
   new backup from the reviewed schema. `rer doctor --json` reports missing
   local inputs and `rer check --profile first-party` checks the command
   contract.
4. When the review passes, pause live writes, take a new pre-upgrade backup
   and bring the reviewed merge into the live fork. Confirm that the live
   source still matches the reviewed merge’s adapted parent. If it changed,
   rehearse again from the new parent. For Cloudflare, follow the
   [deployment instructions](../README.md#deploy-to-your-cloudflare-account)
   and validate with `rer deploy --dry-run` before deploying.

For recovery, keep the pre-upgrade source and archive together. Restore them
into a separate matching installation when needed. Keep the current data
available while you investigate a failure.

## Diagnostics and provider setup

`GET /health` reports runtime/deployment identity, not successful provider
delivery. `rer doctor --json` reports missing input names, their documentation,
runtime requirements and local state problems. It does not validate a bank,
mail sender or provider account. A permission refusal identifies the missing
authority; use the installation owner to review roles rather than granting
access merely to clear an error. Share a redacted error and the commit, never
an archive, `.dev.vars`, `.env`, sign-in link or `RER_OPEN` credential.

Current outbound mail uses Resend, configured under the README deployment
steps; [Resend pricing](https://resend.com/pricing) and your Cloudflare usage
are billed by those providers. Local development suppresses mail. Provider
acceptance is not delivery. The app has no telemetry or remote license check;
Git, package installation, browser downloads and an explicit deployment still
contact the services required for those commands. Future payment, messaging,
screening and other integrations must document their own provider setup and
operational diagnostics before shipping.
