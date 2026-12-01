# Northwind Freight Housing

Northwind Freight is a fictional 60-truck regional carrier based in Columbus,
Ohio. It leases a few furnished units for drivers on overnight layovers and
for new hires relocating to Ohio. Terrace manages those leases, repairs and
unit handovers. Fleet dispatch, payroll and freight billing stay in their
existing systems.

## Apply the business settings

Work in your own Terrace fork. Record the upstream commit that you start
from with `git rev-parse HEAD`.

1. Set `name` to `Northwind Freight Housing` and `primaryColor` to `#0D5B47`
   in `src/branding.json`. Set `--rer-accent` to the same color in
   `public/rer-theme.css` and keep white `--rer-accent-text`.
   Copy [installation-copy.json](installation-copy.json) to
   `src/installation-copy.json`. Keep the `{deployment}` placeholder in the
   Lobby text. These settings are source files to commit in the fork.
   Review these changes on the installed instance. Keep the seed run site at its existing deployment.
2. Start with `rer dev`, complete owner setup, and verify the installed
   Lobby (`/`) and resident sign-in (`/portal/signin`). The portal should show
   the Northwind name, the green primary button and the driver-housing
   wording. `/apply` uses the installation’s name too.
3. Under **Properties**, add portfolios **Central Ohio Driver Housing** and
   **Northeast Ohio Driver Housing**. Add **Columbus Driver Lodging**
   (multifamily, `America/New_York`) under Central and **Akron Driver Lodging**
   under Northeast. Add Columbus units **C-101** and **C-102**, and Akron
   unit **A-201**. Use fictional addresses. Keep C-101 vacant for the turnover
   drill. Attach test tenancies to C-102 and A-201 to test scope.

## Record, find and export housing use

Open **Properties → Custom fields, reports & documents**
(`/app?tab=custom`).

1. Under **Define a custom field**, select **Central Ohio Driver Housing**
   and record type **unit**. Use [custom-field.json](custom-field.json) for the
   field key, label, type, reason, choices, allowed roles and required setting.
   Paste the `options` and `readRoles` arrays into their respective JSON fields.
2. Under **Fields and values → Driver housing use → Record a value**, choose
   C-101 and select `Overnight layover`. Record `New-hire relocation` for C-102.
   Each starts at value version `0`. Use a source such as
   `NW-HOUSING-REGISTER-01`. Both units should appear under the field.
3. Use **Save a custom report** in the same portfolio and record type. Name
   it **Overnight layover units**, paste [layover-report.json](layover-report.json)
   as the specification, use the same allowed roles and enter a definition
   reason such as `Dispatch housing review`. Under **Saved reports
   and templates**, choose **Run report**, then **Export CSV**. The equality
   filter returns C-101 and its housing use. Check that C-102 is absent from
   both outputs.

This uses Terrace’s custom field and report builder. No application schema
migration is required.

## Hand a turnover to a scoped teammate

1. Use [Exercise a scoped teammate locally](../../docs/roles-and-erasure.md#exercise-a-scoped-teammate-locally)
   to invite **Jordan Lee**, a maintenance coordinator assigned only Central
   Ohio Driver Housing. Jordan can view the custom field and run the report
   for Central Ohio. Verify that Jordan cannot edit the field, view an Akron
   tenancy, approve spend or download the installation backup.
2. As owner, open **Workflows** (`/app?tab=workflows`) and use **New template**
   to create a **Unit turn** template named **Driver lodging turnover**. Set **Condition**
   to **Columbus Driver Lodging**, paste [turnover-steps.txt](turnover-steps.txt)
   and choose the owner for escalation. Take Jordan’s operator ID from the
   **Assignee ids** list after they have signed in. Append ` | OPERATOR_ID`
   to the first step to assign it to Jordan. Leave contact limit blank and enter
   `Driver lodging turnover playbook` in **Why this template**.
3. Open a turnover board for vacant C-101 in **Properties**. In **Workflows**
   select **Run now**, then open the resulting run as Jordan. Record the
   reference to the condition photos and key count within one day. In the
   owner session, finish and check the board’s make-ready tasks and publish
   the board as ready. Return to the workflow and record the board reference
   on the gated step. Keep provider delivery off for the exercise.

The first step and its deadline are the company’s workflow change. The
turnover and approval rules still use Terrace’s normal product behaviour.

## Review the next release and recover the workspace

Commit the three branding paths in your fork. Follow [Backup and
restore](../../docs/backup-and-restore.md) and [Reviewed upgrades](../../docs/upgrades.md).
Check that the Lobby and portal copy, the two field values, the one-row
report CSV and the turnover evidence survive. Keep Jordan’s scope in the
private roster and recreate access in the restore installation. Select the
destination owner and Jordan’s new account when revising the workflow
template before using it again.
