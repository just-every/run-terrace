# Inspections and maintenance

Open **Inspections & maintenance** and choose the tenancy. Owners and admins record inspections and approve maintenance. Every operator can read the records and prepare maintenance for review.

## Compare rooms and save a maintenance checklist

For two inspections with room findings, open **Compare rooms and review maintenance checklist** on the move-out inspection. To prepare the records first, start each one with **New inspection** and choose **Set up a room checklist for entry or exit comparison** before you complete it.

1. In **Configure room & asset checklist**, choose **move in**. Enter one line per item, such as `study-shelf | Study | Shelf`. Save the checklist. Record the notes, reading (or `none`), original, capture date and source. Choose **Sync findings for review**.
2. On the later inspection, choose **move out** and select the earlier inspection by date, source and rooms. Reuse the same keys, rooms and asset names. Sync this checklist too. A simple photo inspection without room findings keeps its originals but cannot supply a room comparison.
3. Follow the item key even if the rows changed order. The inspection date identifies the record. The notes carry the checklist capture date. Each file shows its own original date. **View original** opens a preview alongside the notes. Previews can use different scales. To check fine details, download each original using its filename and compare at the same scale. A later upload leaves that link on the captured version.

### Read the open count

In **Inspections & maintenance**, find **Current room comparisons** under **Inspections**. The total covers the current findings and saved reviews for the selected tenancy, including comparisons with no review or no notes selected. An inspection can be complete while its comparison is still open.

Add the open counts beside the exit dates to check the total. Each count already includes the visit flags shown below it. A shelf that is both flagged and unreviewed adds one to the total. A shelf in another comparison counts separately. Follow an exit link to check the items against the dated sources.

A fully reviewed comparison with no flags stays in the list with zero open. An exit without current findings has no row. Earlier reviews stay out of the total.

- **Needs a visit** includes missing findings or views, a key reused for a different room or asset, identical sets of originals and reversed checklist or original dates. A condition recorded as **unknown** on either side still needs a visit, even after a visual review. Choosing **Needs a visit** or **Conflicting notes** also flags the item.
- **Not reviewed** means there is no review choice yet. Some of these items already need a visit. The open count adds only the remaining unreviewed items to the visit count, so each item counts once.
- **Reviewed** means someone chose **Visible difference** or **No difference seen** and no visit is flagged. Opening files or selecting notes alone leaves the review choice unchanged.

The detail follows the choices on screen. Your browser may bring back unsaved changes when you return. After saving, use **Back to inspections & maintenance** to check the updated total. The draft counts items with selected notes separately. Selecting two notes from one item adds just one item to that count.

Open both originals and check that they show the same side and area clearly enough to compare. Terrace does not interpret the drawings or notes. For example, a front drawing with two tabs and a reverse drawing with one cannot tell you whether a tab disappeared. Choose **Needs a visit** and record which view would let you compare them. If the accounts disagree, choose **Conflicting notes** and say what needs checking. Different wording alone may describe the same thing.

### Hand over selected notes

Check **Include entry note**, **Include exit note** or **Include my observation** for the text you want in the draft. **Save review and checklist** keeps all review choices and observations with the comparison. In **Maintenance**, follow a selected item back to its sources or choose **Check all reviews and visit flags** to see every item, including those left out of the draft.

Edit and save again to revise the same checklist. Clear all the checkboxes and save to remove it from Maintenance. Reopen the comparison on the move-out inspection to see the saved revision and observations. If another edit intervenes, reopen the current review before making changes. A newer capture keeps the earlier review available as read-only history. The checklist is for review only. Saving it creates no job and contacts nobody.

## Complete a photographed inspection

1. Open **New inspection**, enter the inspection date and any initial notes, then select **Create inspection draft**.
2. In the draft, choose a JPEG or PNG up to 1.5 MB and select **Save photo evidence**. Repeat to retain further photos.
3. Check the saved photographs and enter the inspection notes.
4. Select **Complete inspection**.

Completion requires notes and at least one saved photo. The completed record retains the date, notes, photographs, completion time and actor. **Evidence details** shows each photo's filename, size, upload actor and time, and SHA-256 fingerprint. The filename link opens the saved image.

## Prepare maintenance

Under **Prepare maintenance**, enter the work required, vendor name and email, due date and estimate in USD. Select **Prepare for approval**.

The new job reads **Prepared · awaiting approval**. Preparing does not approve the work or contact the vendor. A member-account agent stops here and hands the job to a person for review.

## Approve and send the packet

1. An owner or portfolio manager reviews the scope, vendor details, date and estimate, then selects **Approve maintenance**. Whoever prepared the work, or last changed its terms (scope, estimate, quote or vendor), cannot approve it; another approver must. If nobody else could approve, Terrace keeps your own approval labelled “self-approved: no second person”.
2. Terrace saves an approval snapshot and changes the job to **Approved · awaiting external handoff**.
3. Select **Download approved email packet (.eml)**.
4. Open the packet in your own email client, check it and send it to the vendor.
5. After sending, enter an **Email or external handoff reference** and select **Record external handoff**.

Downloading an `.eml` file does not send it. The final state, **Sent · external handoff recorded**, means a person recorded the external handoff. Terrace does not deliver the maintenance email or confirm receipt by the trade.

## Dispatch and record technician replies

Local dev and demo suppress maintenance mail. Selecting **Dispatch approved work by email** there records a suppressed attempt, leaves the work awaiting dispatch and does not unlock technician replies or escalation. Every approval permits one dispatch attempt, including a suppressed attempt. Use the downloadable packet and record the external handoff to try that local path instead.

To try provider dispatch, use a deployed installation with working mail. For the declared Resend provider, configure `MAIL_PROVIDER=resend`, a verified sender in `MAIL_FROM`, and a private `MAIL_API_KEY`; follow the [deployment instructions](../README.md#deploy-to-your-cloudflare-account). This requires the account owner's provider configuration. Do not put credentials in Git.

1. Prepare and approve work in that installation, then choose **Dispatch approved work by email**. Check the recorded outcome. Provider acceptance does not establish delivery or completion.
2. After an accepted dispatch, open **Record technician progress**. Enter the **Technician state** and **Reply source and next action**, then select **Record technician reply**. Receive the reply outside Terrace and record its source; this flow does not automatically ingest inbound email. Completion also needs the approved checklist tasks.
3. If the due date or arrival window is missed, enter **Human escalation, contact evidence and next action** and select **Record human escalation**. Technician progress does not resolve the resident issue.

## Check the retained evidence

**Approval evidence** shows the reviewer, role, approval time, approved version, snapshot and snapshot fingerprint. The approved email packet remains downloadable, and the job retains the external handoff reference and recording actor and time.

Approvals and changes check the current version. If another action changed the record, reopen the current page and review it before acting. [Backups](backup-and-restore.md) include photographs and approval records.

## Recurring maintenance

Under **Recurring maintenance**, an owner, portfolio manager or maintenance coordinator adds a schedule: the work, trade, directory vendor, an optional asset or completed inspection it comes from, how many months between occurrences, the first due date, a budget per occurrence and how many days ahead orders are created.

Select **Run the scheduler** to create one order, awaiting approval, for each occurrence due within its lead days. Running it again never creates a second order for the same occurrence. Before an occurrence has an order you can defer it to a later date with a reason. An occurrence past its due date whose order has not been handed off appears under **Overdue occurrences**. When an asset is replaced, its schedules follow the replacement.

## Vendors

Under **Vendors**, an owner, portfolio manager or maintenance coordinator keeps the vendor directory: name and contact details, specialties (trades such as plumbing or hvac), service areas (ZIP codes or cities), W-9 status, insurance and license expiry, availability, hourly rate and standing (preferred, approved or blocked).

When preparing maintenance, choose a directory vendor and the trade. Terrace checks that the vendor has that specialty, serves the property, has a received W-9 and is insured (and licensed, when a license is recorded) through the due date. Work for a vendor that does not qualify, or for an unlisted vendor, is held: the job shows each issue, and approval and the recorded handoff are refused until an owner or admin records a documented exception for those issues. Qualification is checked again at approval and handoff, so a vendor whose insurance lapses after preparation is held too. Prepared work can be reassigned to another vendor before approval.

## Assets and warranties

Under **Assets & warranties**, an owner, portfolio manager or maintenance coordinator records the selected tenancy's installed equipment: what it is, where it is, make, model, serial number and installed date, with an optional warranty provider and end date, a manual link or where the manual is kept, and a planned replacement date and cost.

When preparing maintenance, choose the asset the repair is for. A repair due on or before the asset's warranty end is listed as **under warranty** with the provider to claim from; any other repair is listed as the owner's cost. Approved estimates are totalled per asset. Terrace flags warranty coverage; it does not file or confirm a claim.

To replace equipment, open **Record a replacement** on the asset and enter the new equipment. The old asset stays, marked replaced on the new installed date, with its service history; new repairs link to the replacement.

## Quote requirement

With the owner's spending limit you can record how many quotes the owner wants above an amount (for example two quotes above $400). Work above that amount cannot be approved until that many quotes are recorded on it.

## Service report

On the **Properties** page, **Maintenance service report** downloads a CSV of maintenance jobs, filtered by the date they were prepared, property and status (choose **Unresolved** for the open queue). Each job shows its status, how long it has been open, hours from preparation to the first approval and to the handoff, and hours to the resident's confirmation. A vendor's completion report, a reopened job or a job closed without the resident's confirmation has no resolution time. `GET /api/maintenance-report` returns the same report with vendor performance, asset cost and budget variance. Costs are approved estimates, not invoices. Appointment booking time and open emergencies are listed as not recorded until those features exist.

