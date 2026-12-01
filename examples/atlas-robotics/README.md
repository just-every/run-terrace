# Atlas Robotics Housing

Atlas Robotics is a 120-person Berlin hardware company that deploys
warehouse robots. Its US field team uses two Seattle apartments for rotating
commissioning engineers and on-call field support. This example adapts Terrace
for the Facilities team that coordinates those apartments. The data is fictional.

## Brand the installation

From a clean checkout of this example's revision, create a work branch in
your own fork and apply the example. Commit the resulting source changes
when you want to keep the adaptation.

```sh
git apply --check examples/atlas-robotics/branding.patch
git apply examples/atlas-robotics/branding.patch
rer dev
```

To commit the branding, stage the four changed files, run
`node scripts/edition-authoring/cli.mjs lock` and
`node scripts/edition-authoring/cli.mjs check`, then include the regenerated
`sources.lock.json` in the commit.

Finish owner setup privately. Look for **Atlas Robotics Housing** and a
deep teal accent on the lobby, setup and sign-in, and for the Atlas housing
copy in the signed-in app. The branding file sets the name in the lobby and
operator app. The patch edits the theme tokens and the operator introduction
in `src/terrace/view.ts`. This example
covers the installed Facilities workflow. The Terrace run site and
resident-facing application and portal journeys are outside this example.

## Record and find housing allocations

1. In **Properties**, add a **US Field Housing** portfolio and a **Seattle
   Field Housing** property of kind **Multifamily** in
   `America/Los_Angeles`. Add units **A1** and **A2**. These are residential
   apartments. Atlas retains its Berlin headquarters and housing operations
   outside this example.
2. Open **Open custom reports & documents** from Properties. Define an optional,
   unit-level **Housing allocation** field in **US Field Housing**. Use key
   `housing_allocation`, type **select**, choices
   `["Commissioning","Field support","Visitor"]`, allowed staff roles
   `["portfolio_manager"]`, and change reason **Facilities roster FAC-12**.
3. On the field card, use **Record a value** for each unit. Enter
   **Commissioning** for A1 and **Field support** for A2, value version
   `0` and source **Seattle housing roster FAC-12**. The field card lists
   both values.
4. Under **Save a custom report**, use the same portfolio and record type.
   Name it **Commissioning housing**, give it the same role list and a
   reason, and paste
   [commissioning-report.json](commissioning-report.json) under **Report
   specification**. **Run report** finds A1. **Export CSV** contains that
   same unit, value and source lineage. Change the filter to `Field support`
   in a second report to find A2.

## Start renewal review 60 days before expiry

Atlas Facilities starts lease review 60 days out to allow time to reserve
alternate housing ahead of commissioning. The team first reviews the rotation
schedule, then records its extension or relocation decision. Both steps require
human evidence.

1. Add two tenancies for the Seattle units. For a local trial, give A1 a
   lease end 45 days from today and A2 a lease end 75 days from today. Use
   fictitious names, `example.test` mailboxes and USD recorded rent. Use
   **Properties → Open renewals → Schedule renewals** with a date window
   spanning both lease ends, and select Seattle Field Housing.
2. Open **Properties → Open workflows → New template**. Set name **Atlas
   housing renewal review**, kind **Renewal**, trigger **60**, property
   **Seattle Field Housing**, contact limit **1**, and the reason from
   [renewal-template.json](renewal-template.json). Choose your current owner as
   escalation contact. Leave assignees blank for the trial. The JSON shows the
   native `workflow.template` command inputs. When using that command, supply
   the destination `propertyId` and `escalateTo` separately.

   ```text
   task | Check the commissioning rotation and confirm housing demand | 5
   task | Record the Facilities extension or relocation decision | 10
   ```

3. **Ready to start** lists A1. In this disposable installation, select
   **Run now** under **Sweep**. It starts one run and sends nothing. Open the
   A1 run, check the five-day first task and record its evidence. The next
   action is to record the Facilities decision within ten days of that first
   completion. A2 remains outside the start window.

## Check backup and upgrade

Keep the source commit with the `.rer` archive and the private settings
separately. Restore into an empty checkout of that commit using [Backup and
restore](../../docs/backup-and-restore.md). Compare the commissioning CSV and
check the readable ZIP for the field and workflow template. Review the open run
as evidence. Save a new template version with the review owner's ID. In the
review installation, schedule a new eligible renewal and check that a sweep
starts it with the new template version. For an upgrade, record the same checks before and after
following the [reviewed upgrade](../../docs/upgrades.md).

The repeatable public-door check runs from the checkout root after installing
dependencies. It builds a disposable installation and needs no provider account.

```sh
TERRACE_ASYNC_SQL=1 node --test examples/atlas-robotics/adaptation.test.mjs
```
