# Backup and restore

Only the installation owner can export or restore a backup. Archives contain personal tenancy and property records: keep them private and store them somewhere separate from the running installation.

## Download a backup

Open **Data & access**, then select **Download installation backup (.rer)**. The archive includes product tables, rent records, photographs, approvals, original import bytes and import journals.

Keep three items together in private storage:

1. The `.rer` archive, including the latest archive after any erasure.
2. The exact running source commit and a retained copy of that commit in your fork or Git backup. Commit branding, example/config files, custom modules and migrations before recording the SHA with `git rev-parse HEAD`.
3. A separate copy of the installation's private settings and deployment information, including where the credentials are kept. Sign-in sessions, credentials, private settings and the development outbox are excluded from the archive.

For a command-line export of **local data**, stop writes and run from the installation checkout. Creating a private directory outside the checkout avoids including the archive in a commit or build.

```sh
rer dev --stop
mkdir -m 700 -p ../terrace-backups
rer export --output "$(cd ../terrace-backups && pwd)/terrace.rer"
```

The pinned CLI exports the local store. Use the signed-in backup button for hosted data.
Relative CLI outputs in the checkout's `exports/` directory are Git-ignored.

## Restore in the browser

1. Start a separate empty installation from the source commit recorded with the backup. Company content initializes an office profile and History on startup. Keep the `content` property out of the destination's `src/first-run.json` until the browser restore succeeds. Keep a copy of the original file and put it back after the restore. The restored office profile takes precedence when the Worker starts with company content again.

   For a local rehearsal, clone your own checkout and replace `BACKUP_COMMIT` with the recorded SHA:

   ```sh
   git clone --no-hardlinks . ../terrace-restore
   cd ../terrace-restore
   git switch -c restore-review BACKUP_COMMIT
   # If src/first-run.json has a content property, remove that property in this checkout before starting it.
   rer dev
   ```

   Open the new installation's private `RER_OPEN` link and finish owner setup before adding any product records. The clone contains tracked source and uses a fresh local store. If `rer` is missing from PATH, use `"$HOME/.local/bin/rer"`.

   For Cloudflare, use a separate checkout and RER installation with its own deployment state and distinct Worker and D1 resource identities. Follow the [deployment instructions](../README.md#deploy-to-your-cloudflare-account) with your own credentials, deploy and finish its owner setup before restoring. Do not use the managed seed deployment or reuse the source installation's resources; Cloudflare provisioning needs the account owner.
2. Open **Data & access**, then **Restore an archive into this empty installation**.
3. Choose the **Backup archive**. Browser uploads accept archives up to 20 MB.
4. Prefer a backup made after the latest erasure. If considering an older archive, choose the later backup from the same source as **Later backup / erasure journal**. When the journal identifies erased records in that archive, the entire restore is refused: restore the newer backup instead. The journal does not remove records from an older archive and restore the rest.
5. Type `RESTORE` and select **Restore archive**.
6. Check the restored tenancies, rent entries, photographs and import journals. For an adapted installation, check a known custom value and its source/version, rerun its saved report and compare its CSV. Check workflow templates and runs before running a sweep.

Restore preserves the destination owner and current sign-in. It refuses a nonempty product destination, corrupt archives and data blocked by a supplied later erasure journal. The archive does not bring the source installation's sessions or credentials into the destination.

## Restore with the command line

Use the CLI in a separate empty **local** checkout of the backed-up revision. Import creates the local product store. Set up its owner and open the app afterward.

```sh
rer import --input /absolute/path/terrace.rer --yes
rer setup
rer dev
```

When the source has since erased a tenancy, provide its later archive:

```sh
rer import --input /absolute/path/old.rer --journal /absolute/path/later.rer --yes
```

## Resume an adapted installation

Field definitions, value history, saved reports and workflow rows travel with the archive. Source edits such as branding travel with Git. Check both when testing a restore.

Workflow templates retain the original configurer, assignee and escalation IDs. A separate installation creates new operator IDs. On a sweep, the scheduler skips a template whose configurer lacks current authority and escalates its running or paused runs to the current owner. Before resuming routine work, review any restored runs and their evidence. Under **Properties → Open workflows**, have the destination owner open **Change** on each active template, select the destination escalation contact, replace any step assignee IDs and save a new version. The new version applies to future runs. Existing runs keep their original version. The sweep starts only matching records without a previous run for that template. Review and close escalations individually before manually starting replacement work, so outstanding contacts and evidence are accounted for.

## Keep erasure decisions with your backups

After [erasing a tenancy](roles-and-erasure.md#erase-a-tenancy), download a new backup. Use that newer backup when restoring. If an older archive is being considered, supply the later archive as the erasure journal. When its fence blocks the old data, restore a backup made after the erasure.

An offline old archive cannot know that a tenancy was erased later. Supplying the later journal carries that decision to the new installation. Erasure in Terrace does not delete copies of archives you have stored elsewhere; manage those copies under your own retention process.

`rer reset --yes` removes local data and settings. Export anything you need to keep before a deliberate reset. Do not reset an existing installation merely to make it an empty restore destination.

## Readable export

**Download readable export (.zip)** under **Backup and restore** gives the same records in a form you can open without Terrace: one CSV per table, every photograph as its original file (its SHA-256 is in the CSV cell and in manifest.json), and a README listing what to reconnect after a restore (mail delivery, people and their roles, authenticators, any identity provider). The ZIP manifest lists excluded tables and columns, and the readable copy redacts restricted document metadata. Use the private `.rer` backup for restore and complete portable records.

Use **Export CSV** on a saved custom report for a business-facing extract with subject labels, filters and source lineage. For a custody check, open the ZIP's `manifest.json` and inspect `tables/tt_custom_fields.csv`, `tables/tt_custom_values.csv`, `tables/tt_custom_definitions.csv` and `tables/tt_workflow_templates.csv`. The ZIP contains internal IDs and version history, so keep it private like the backup.

