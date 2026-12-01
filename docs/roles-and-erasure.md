# People, roles and erasure

Each operator signs in with their own identity. Permissions come from the authenticated session and current operator record.

## Choose a role

The owner holds every action: access and people, integrations, money authorities such as the one-time currency confirmation, and data custody (move-in, backup, restore and erasure). Everyone else holds one role:

| Role | Access |
| --- | --- |
| Portfolio manager | Tenancies, households, renewals and their approval, rent, charge terms and runs, statements, the rent roll, properties and units, inspections, vendors and schedules; approves maintenance within the owner's per-property limit and budget. No access changes. |
| Leasing | Tenancies, households, move-out, transfers, turnovers and renewal proposals. No ledger, receipts, statements, collections, rent-roll money, bank accounts or EINs. |
| Bookkeeper | Rent charges, receipts, corrections, the charge run, arrears follow-ups, statements, collections, the rent roll, legal entities and operating accounts. No people or access. |
| Accountant | Reads every ledger and downloads every statement, rent roll and collections report. Posts nothing. |
| Maintenance coordinator | Inspections, maintenance preparation, quotes, reassignment and handoff, completion records, assets, vendors, schedules and turnovers. Never approves spend, sets owner limits or posts money. |
| Member | Reads their portfolios and prepares renewal, arrears and maintenance proposals for a person to review. |

Each role covers either all portfolios or only the portfolios you assign. Staff reach only tenancies on units in their portfolios: other records answer "not found" on every page, API call and download, and an action outside the role is refused. A tenancy without a unit, and changes to the company, legal entities, operating accounts or the portfolio list, need all portfolios.

Agents should use a member account. A person's own account reviews and approves prepared work. Preparing a proposal never confers approval authority. See the [command API](../API.md) for each command's roles.

## Invite an operator

As owner, open **Data & access**. Under **Invite an operator**, enter the name and email, choose the role and tick **All portfolios** or the portfolios they work in, then select **Send invitation**. In a deployed installation, the invitee follows their emailed link to confirm access. Check the role and scope shown on their **Operators** row. All portfolios includes future portfolios and tenancies without a unit. Selecting neither scope leaves the account with no portfolios.

To change someone's role or portfolios later, open **Change role or portfolios** on their row and save. The change applies to their next request and appears under **Role changes**. Moving someone between portfolio manager and any other role also signs them out, because it changes their sign-in tier.

When Terrace was upgraded to these roles, existing admins became portfolio managers over all portfolios and existing members stayed members over all portfolios.

### Exercise a scoped teammate locally

1. Start the development installation and complete its private `RER_OPEN`
   handoff as the owner. Create the portfolios, properties and units before
   inviting the teammate. Assign each test tenancy to a unit.
2. In **Data & access**, invite a synthetic address such as
   `housing-coordinator@example.test`. Choose **Maintenance coordinator**, leave
   **All portfolios** clear and tick only the intended portfolio.
3. Use a second browser profile or private window on the same computer. Open
   the installation’s private `RER_OPEN` link there to set the development
   cookie. Then go to `/signin` on the same origin and select **Sign in as**
   followed by the invited person’s name. That choice accepts the pending invitation and
   switches the session in that profile. Keep the first profile as the owner.
   Local development suppresses email, so use this sign-in chooser for the
   test. The built-in `member` persona has its own account and scope.
4. In the teammate’s session, open **Properties** and **Inspections &
   maintenance**. Verify an assigned record appears and a direct URL to the
   other portfolio returns 404. Check that a direct request to
   `/api/backup` returns 403 and that Data & access offers no backup or
   restore controls. Give them only the role and portfolio needed for the
   work they must perform.

For actual invitations, configure delivery using the
[operating instructions](../README.md#deploy-to-your-cloudflare-account).
After a restore, recreate each operator and scoped assignment using your
private roster, then repeat the allowed and denied checks.

## Two-step sign-in

Open **Data & access**, then **Set up or manage two-step sign-in**. Select **Set up an authenticator**, add the key to an authenticator app (Google Authenticator, 1Password, Authy or similar), enter the 6-digit code it shows, and save the ten recovery codes: each works once and they are not shown again. From then on each new sign-in asks for a code (or one recovery code) before anything else. Five wrong codes in 15 minutes pause attempts for 15 minutes.

As owner, after passing your own authenticator, you can require a second factor for everyone who signs in with an email link; people without one set it up at their next request. People who sign in through your organisation's identity provider follow that provider's MFA instead. If someone loses their device and recovery codes, **Reset authenticator** next to their name lets them set up a new one.

Changing bank references, legal entities, invitations, roles, deactivation, the requirement or a reset also asks you to confirm by email: Terrace sends a link to your address, and the change works for 10 minutes after you open it in the same browser. Signing in by email link counts for its first 10 minutes.

## Remove access

Under **Operators**, select **Deactivate operator** for the person whose access should stop. Their sessions are invalidated. **Activate operator** allows an inactive operator to regain access. Only the owner invites, deactivates or changes roles. Each person should use their own sign-in identity; do not share the owner's sign-in link or credentials.

## Erase a tenancy

Only the owner records and reviews resident access or erasure requests. Terrace does not contact the resident when you record a request. Erasure removes eligible evidence and affected import custody; financial amounts, dates, currency, accounting links and close evidence remain.

1. As owner, open **Data & access** and find **Resident requests, retention & legal holds**.
2. Expand the exact address and resident you intend to review. For an access request, select **Access** under **Request kind**, enter the **Resident request reference** and select **Record resident request**. **Download this resident’s access file** downloads their records for you to handle.
3. For erasure, select **Erasure** under **Request kind**, enter the **Resident request reference** and select **Record resident request**.
4. On that request, select **Review retained records**. Read the retention dates, legal holds and reasons for keeping records.
5. Enter the resident's exact saved email under **Type resident email to confirm**, then select **Erase eligible records**. Terrace refuses an ineligible erasure or a review that no longer matches current records and holds.
6. Download a new backup immediately after each erasure to retain the restore fence.

Lease evidence is retained through seven years after lease end. Accounting identity is retained through seven years after its calendar fiscal year. Screening normally has a two-year period, or five years for adverse action; uploaded screening documents use the last upload date. Communications have a three-year period. The last retention day is included. The review shows the dates and reasons that apply to this tenancy.

To place a hold, choose **Hold class**, enter **Legal hold reason** and select **Place legal hold**. To release an active hold, enter **Release reason** and select **Release hold**. Review the request again after a hold changes. Lease retention or a lease hold prevents lease-evidence erasure; retained screening or communications can also prevent it. An accounting period or hold can allow eligible lease evidence to be erased while accounting identity remains retained.

Eligible erasure removes inspections, photographs, work approvals and other eligible tenancy evidence, withdraws affected import custody and removes resident portal access. If accounting identity remains retained, the tenancy's identity and required accounting records stay. Once that retention and any accounting holds have ended, record and review another erasure request to remove personal text and retain the financial evidence under an opaque alias. Erasure does not delete the rent ledger. Audit evidence and a hashed email suppression record remain; Terrace refuses to reintroduce the erased tenant email through native intake or imports. Other tenancies remain.

Review your record-retention obligations before erasing and place any required legal holds.

If a retained import CSV contains the erased tenancy alongside others, that original file is withdrawn in full. Other tenancies and their remaining import plans continue to work. See [Move in](move-in.md#authority-archive-restore-and-erasure) for the custody details.

When [restoring an older backup](backup-and-restore.md#keep-erasure-decisions-with-your-backups), provide the later archive as the erasure journal. Offline copies do not learn about erasures automatically.

## History

**Data & access** links to **History** for the owner, portfolio managers and accountants. It lists every change, with who made it, their role and its version at the time, the tenancy, the source they gave (a lease reference, receipt reference or reason) and the outcome, plus sensitive reads (statements, rent rolls, collections, photo and packet downloads) and exports (backups, readable exports, history exports). Portfolio managers and accountants see history about tenancies in their portfolios; the owner and accountants can export it as CSV, and each export is itself recorded. History, rent charges, receipts and corrections cannot be edited or deleted through ordinary record editing. Eligible erasure redacts personal text while preserving financial amounts, dates, accounting links and close evidence under an opaque alias; undoing an eligible move-in can remove its imported records.

