# Adapt Terrace in your own checkout

Start from your runnable Terrace checkout and commit your source changes in
your own branch. Use a fresh local installation to try the adaptation. The
[Atlas Robotics example](../examples/atlas-robotics/README.md) works through
branding, a custom field with a filtered export, and a renewal workflow.

## Choose where each change lives

- **Branding.** The installer writes the public name and colour to
  `src/branding.json` from `APP_NAME` and `PRIMARY_COLOR`. In a Git checkout
  you can edit that file directly. The installed lobby reads its name and
  colour through `src/identity.ts` and uses the shared setup and sign-in copy
  in `src/base/lobby.ts`. The signed-in app uses the same name for its title
  and wordmark. Edit its introductory line in `src/terrace/view.ts`. To change the visual accent, review
  `public/rer-theme.css` and the shared palette in `public/fonts/fonts.css`.
  Check the installed lobby, setup, sign-in and signed-in app separately.
  Check the resident-facing pages your installation actually uses. Some views
  still have written-in Terrace labels. Edit the relevant view in your fork
  when you need a different label. The seed's run site has its own copy and
  source in `src/site/`.
- **Custom fields and reports.** Definitions and values live in the
  installation database. Define them through the native builder or the
  [command API](../API.md#governed-custom-fields-reports-and-documents-report-005).
  Keep the field keys, options and report specifications in source so a new
  installation can reproduce them. Resolve portfolio, subject and field IDs
  in the target installation.
- **Workflows.** Make templates through the native Workflows page. Keep the
  policy and steps in source and select the property and people in each
  installation. Edits create a new template version. Existing runs keep the
  version they started with.

## Create, list, find and export a field

1. Create a portfolio and a property under **Properties**. Add a unit if
   the value belongs to a unit. The custom builder can use a unit, property
   or recorded owner as its subject.
2. Under **Properties → Open custom reports & documents**
   (`/app?tab=custom`), open **Define a custom field**. Choose the portfolio
   and record type, give it a stable lowercase key, select the type and set the
   staff roles that can read it. An empty role list restricts reads to the
   owner. The **Require a value when recording** checkbox governs a submitted
   value. New or existing subjects can still have no value.
3. Under the field's card, open **Record a value** and select the subject.
   Select a configured choice for a select field. Enter the source reference
   and value version `0` for its first value. Use
   the latest listed version when correcting a value. See the recorded
   subject, value, source and version under **Fields and values**.
4. Under **Save a custom report**, choose the field's exact portfolio and
   record type. Use its stable key in the specification. For example, for a
   field with the key `access_category`, find the subjects with the exact
   value `Escorted`:

   ```json
   {
     "columns": [{"key": "category", "label": "Access category", "field": "access_category"}],
     "filters": [{"field": "access_category", "op": "eq", "value": "Escorted"}]
   }
   ```

   Use `contains` for a case-sensitive substring of a **text** field and
   `eq` for a configured **select** choice. Leave out `filters` to list
   every subject of that type in the portfolio, including blank values.
   Save a separate filtered report or use **Revise saved report** to change
   the search. After revising the field schema, review and save a new report
   version before running it again.
5. Open **Run report** and **Export CSV** on the saved report card. They use
   the same saved filters and the current reader's access rules. The CSV
   includes the subject label and source lineage. For full data custody and
   recovery, see [Backup and restore](backup-and-restore.md).

## Make a workflow match real work

A template matches an existing source record. A renewal template needs an
open or countered renewal tied to a current lease. Use **Properties →
Open renewals → Schedule renewals** for the relevant lease-end window, then check
the follow-up queue. A unit-turn template instead needs an open make-ready
board. A prospective tenant or a lease alone cannot stand in for either record.

In **Properties → Open workflows**, create the template as the owner or a
portfolio manager with access to every portfolio. Choose the property if the
rule is site-specific. Check **Ready to start** to confirm which
subjects match the rule before using **Run now**. That button runs the same
installation-wide sweep as the hourly schedule, including other active
templates and recurring maintenance. For a one-record check, use the
matching row's **Start** button. Inspect the run's next action, due day and
evidence before concluding the change works. A sweep sends nothing.

After restoring to an independent installation, check for templates marked
as needing a new configurer, then review and rebind them under **Change**.
[Backup and restore](backup-and-restore.md#resume-an-adapted-installation)
describes what happens to existing runs.

## Preserve adaptations through an upgrade

Follow the [reviewed upgrade](upgrades.md) on a separate checkout at the
backup's source commit. Restore the data there before merging. Compare a
known value and filtered CSV, the installed brand, and the workflow's next
action before and after the merge. Source and private settings require
separate custody alongside the data archive.

The edition source lock tracks branding and other committed files. After
reviewing the merge and staging intentional edits, regenerate it with
`node scripts/edition-authoring/cli.mjs lock` and run
`node scripts/edition-authoring/cli.mjs check` before committing.

If your adaptation needs a database table, add a forward migration in
`migrations/core/` and preserve the files already applied. Review
`src/terrace/archive-policy.mjs` for records or columns that must stay with
the installation. Confirm the new table and its intended columns in the
archive manifest, and test restoring at the source revision before applying
the upgrade in the review checkout.
