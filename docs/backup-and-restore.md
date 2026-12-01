# Backup and restore

The installation owner controls both full exports. Keep exports, staff rosters
and private installation settings in private storage outside your Git checkout.

| File | Use |
| --- | --- |
| **Custom report CSV** | Share the rows and columns produced by one saved report, subject to the current reader’s role and portfolios. |
| **Readable export (.zip)** | Take portable records out of Terrace for inspection or migration. It contains a CSV per archived table, original files, a checksum manifest and reconnect instructions. Restricted document metadata is redacted. |
| **Installation backup (.rer)** | Restore portable product records and exact originals into another Terrace installation. Use the matching source revision for the initial restore. |

## Record what you will need

1. Save the exact committed source revision (`git rev-parse HEAD`) and where
   to retrieve it. Keep your source changes, including branding and
   installation copy, in that fork. Keep deployment settings and secrets
   separately in private storage.
2. Record operator email addresses, roles and assigned portfolios in a private
   roster. Record active integrations and who takes over workflows and scheduled
   work at the destination. Accounts, sign-in grants, sessions, authenticator
   secrets, local outbox and private configuration are installation-local.
3. In **Data & access → Backup and restore**, download the readable ZIP. Inspect
   `manifest.json` for table counts, exclusions, redacted cell counts,
   filenames and SHA-256 checksums.
   For Move in originals, `tables/ik_originals.csv` links to the complete files
   under `files/ik_originals/`. The manifest records their source filenames and
   import job IDs. For example, `unzip -t /private/path/terrace-readable-export.zip`
   checks ZIP integrity. Compare a representative downloaded original with its
   manifest SHA-256.
4. Pause writes while taking the transfer snapshot. Use **Download installation
   backup (.rer)** in the browser or, for a local installation, stop dev and use
   the CLI. Keep the filename or its custody record linked to the source SHA.

   ```sh
   rer dev --stop
   rer export --output /absolute/private/path/installation.rer
   ```

## Create a separate restore installation

From the adapted checkout, create a sibling worktree at the commit recorded
with the backup. Replace the revision below with that SHA. The worktree gets
its own settings, owner, local database and browser handoff.

```sh
git worktree add --detach ../terrace-restore <source-commit>
cd ../terrace-restore
```

For a browser restore, run `rer dev`, open that worktree’s private `RER_OPEN`
link and complete **Finish setup**. Add no product records. Open
**Data & access → Restore an archive into this empty installation**. Select
the `.rer` file (up to 20 MB), type `RESTORE` and select **Restore archive**.

For a larger archive, import with the CLI before starting the destination. Its
local working tree and private settings stay separate from the source.

```sh
rer install
rer import --input /absolute/private/path/installation.rer --yes
rer dev
```

Complete owner setup via the private link printed by the destination. Use a
different port or stop the source while selecting the destination’s port. Check
which origin you’re signed in to before restoring. Restore preserves the
destination owner and rejects nonempty destinations and corrupt archives.

For a Cloudflare destination, use a separate installation with distinct Worker
and D1 resource identities. Finish its owner setup before using the browser
restore. See the [deployment steps](../README.md#deploy-to-your-cloudflare-account).

## Verify the fresh installation

- Check tenancies, ledger entries, recorded custom field values, saved report
  results, workflow templates and retained originals. Run the same report CSV
  and compare its rows. Download and compare a representative original.
- The destination retains its own owner. Reinvite staff with their original
  roles and portfolios, and check allowed and denied operations from a second
  session. Reinvite portal users and set up authenticators separately.
- Review workflow authority and any tasks that refer to source operators.
  Revise active templates under the destination owner and choose the current
  assignees and escalation contact before running a sweep. Review unsettled
  historical runs individually. Reconnect provider configuration and confirm
  each sending or scheduling decision before resuming operations.
- Export a fresh backup from the restored installation. Record its source SHA
  and archive receipt. Keep the source and its pre-transfer backup available
  until these checks pass.

## Keep erasure decisions with your backups

After [erasing a tenancy](roles-and-erasure.md#erase-a-tenancy), download a new
backup. If considering an older archive, select the later backup from the same
source as **Later backup / erasure journal** or pass its file to the CLI:

```sh
rer import --input /absolute/private/path/old.rer --journal /absolute/private/path/later.rer --yes
```

The fence refuses the entire older archive if it contains erased records.
Restore a backup made after the erasure. Offline copies cannot learn about
erasures automatically. Manage stored copies under your own retention process.
