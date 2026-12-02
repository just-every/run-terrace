# Move into Terrace

## Complete portfolio manifest

**Complete portfolio migration** on Move in accepts `terrace-migration-v1` JSON.
It is a documented Terrace exchange format, not an incumbent export format or a
claim of provider access. The owner inventories every source record kind, maps
fields, preserves original bytes, previews exceptions and approves the exact
fingerprint. Preview writes nothing. Apply publishes the entire manifest in one
transaction, including the native records, approval, source mappings and retained
account tie-out. Replaying that exact approval writes nothing. A used namespace
cannot be repurposed for another source.

The manifest has these fields:

- `format`: `terrace-migration-v1`; `namespace`: stable source identifier;
  `cutoverDate`: the first native operating day, in `YYYY-MM-DD` form.
- `inventory`: independent source counts for every kind below, including zero.
  Excluded records remain in the source count and retained manifest.
- `records`: objects with `kind`, stable `ref` and a `data` object. References use
  letters, digits, dots, underscores and hyphens. Each kind and reference occurs
  once. Money uses integer USD cents, never floating point or currency conversion.
- `fieldMap`: optional per-kind objects mapping a canonical field name to its
  source column name. Original columns and original JSON are retained unchanged.
- `artifacts`: objects with `ref`, `name`, `type` and `base64` for exact originals.
  Documents and invoices reference them by `artifactRef`. Every original passes
  the existing static content check; that check is not a malware verdict.
- `trialBalance`: independent source rows with `propertyRef`, `ownerRef`, `fund`,
  `account` and signed `balanceCents` (debit less credit). A nonzero difference
  requires an explicit named `exception`; it prevents a complete-switch claim.
- `resolutions`: objects with an exact exception `key`, `action` and `reason`.
  Duplicate or commercial records can be `exclude`d, never silently loaded.
  A missing W-9 can be acknowledged with `hold`: the vendor stays missing its
  W-9 and existing work and payment qualification checks continue to apply.
  Missing deposits, invalid fields, unmapped references and incorrect counts
  require corrected source records and a new preview; reasons cannot waive them.

| Record kind | Canonical data fields |
| --- | --- |
| `owner` | `name`, `email`, `kind` (individual or entity), `mailingAddress`, `w9` (not_requested, requested or received) |
| `property` | `name`, `address`, residential `kind`, `timeZone`, `ownershipFrom`, `owners` with `ownerRef` and `shareBp` totaling 10,000 |
| `unit` | `propertyRef`, `identifier`, `bedrooms`, `bathrooms`, `rentable`, optional `amenities`; vacant units are inventoried independently of leases |
| `household` | stable `identity`, primary `name`, `email`, optional `members` with native `role`, `name`, `joined`, optional `leftOn`, `email` and `phone` |
| `lease` | `propertyRef`, `householdRef`, `ownerRef`, `unitRef`, `starts`, `ends`, `rentCents`, `cadence`, `leaseType`, `depositCents`, `historyFrom`, `historyOpeningCents` |
| `vendor` | `name`, `email`, `phone`, comma-separated `specialties` and `serviceAreas`, `w9`, `standing`, `insuranceExpires`, optional paired `licenseNumber` and `licenseExpires`, `availability`, `dba`, `tinStatus`, `eligible1099`, `box`, `paymentMethod`, `remitAddress` |
| `document` | `leaseRef`, `title`, native `documentKind`, `artifactRef` |
| `deposit` | `leaseRef`, `day`, `amountCents`, `reference` |
| `charge` | `leaseRef`, `day`, unpaid `amountCents`, `description`, `reference` |
| `bill` | `propertyRef`, `vendorRef`, `day`, unpaid `amountCents`, `description`, `invoiceNumber`, `reference`, `artifactRef` |
| `work` | `leaseRef`, `vendorRef`, `dueDate`, `amountCents`, `description`, `trade`, `sourceState` |
| `schedule` | `leaseRef`, `vendorRef`, future `dueDate`, `amountCents`, `description`, `trade`, `intervalMonths` |
| `vendor_ytd` | `vendorRef`, `reportableCents`, `reference` |
| `owner_ytd` | `propertyRef`, `ownerRef`, `incomeCents`, `expenseCents`, `reference` |
| `history` | `leaseRef`, `day`, `type` (charge, receipt, credit, returned_payment or deposit), `amountCents`, signed `deltaCents`, `reference` |
| `opening` | `propertyRef`, `ownerRef`, `fund` (operating or deposit), balanced `lines` with native chart `account`, positive `debit` or `credit` cents |

Review at most 100 records and 1 MB of UTF-8 manifest per atomic migration.
Every property, owner and fund has one opening bucket. Opening receivables must
equal imported unpaid charges, payables must equal imported unpaid bills and
deposit liabilities must equal resident deposits. The account tie-out compares
those independently supplied opening lines with the incumbent trial. Native
charge and deposit journal projections are deducted from the opening adjustment
so balances are never recognized twice. Imported invoices retain their originals
as pending native bills: they import no approval or payment authority. Their
first native approval clears the carried opening liability exactly once.

Resident history covers the previous 24 months, or the whole lease if newer.
Its closing receivable equals the imported unpaid charges. Read-only history
appears separately from collectible opening charges and never posts new cash.
Vendor and owner balance-forwards retain their year and source reference; they
do not create payments or claim a tax filing. Incumbent-specific captures and
the complete MOVE-010 tax and disposition workflows remain separate clauses.

Commands use the ordinary owner-only `POST /api/commands` door:

```json
{"command":"migration.preview","manifest":"exact JSON text"}
{"command":"migration.apply","manifest":"same exact JSON text","fingerprint":"reviewed fingerprint"}
{"command":"migration.journal","migrationId":"retained migration id"}
```

The journal keeps the exact original, per-kind counts, record mappings, resolved
exceptions, approving person and timestamp, and each source and native opening
account with its difference and named exception. The browser transports original
text as `manifestBase64` to preserve line endings. Native imports never grant
portal access, staff approval, consent, signatures or outbound permission.
Erasing an affected resident withdraws shared source custody and approval replay;
other residents' native records and unrelated source fields remain. Another subject's active legal hold protects the shared original. Erasure keeps the numeric account tie-out while withdrawing personal review text. Financial amounts follow existing
retention and archive fences. Full-manifest undo is not offered; MOVE-009 owns
reviewed compensation for these broader migrations.

The first named kit is **Terrace tenancy CSV v1**. It is a documented Terrace
CSV contract, not a claim that an external property platform exports this shape.
No provider connection or external API is involved. The checked-in
[example CSV](../fixtures/terrace-tenancies.csv) contains two fictional tenancies using
`example.com` addresses. It is an import fixture, not seeded application data.

An installation owner opens **Move in**, pastes the CSV and selects a stable
source namespace. **Preview import** produces a read-only dry run: source row
references, normalized native tenancy values, rejections, counts and the exact
SHA-256 plan fingerprint. Nothing is written by preview. The owner reviews
that result and selects **Approve and import these tenancies**. Preparing a
preview never approves it; an agent must stop at preparation until the owner
explicitly approves the fingerprint.

## Bring your records in

1. Prepare a file in the [source shape](#source-shape) below. The example file
   shows the format; replace its fictional records with your own.
2. In **Move in**, paste the CSV and choose a stable **Source namespace**.
3. Select **Preview import**. Check every tenancy, rejection and the displayed
   fingerprint. Correct rejected records and preview again.
4. As owner, select **Approve and import these tenancies** only after reviewing
   the exact plan. Use **Continue approved import** if the job is still applying.
5. Under **Import history**, select **Inspect journal and original** to check
   progress and download the exact retained CSV.

**Undo import** removes unchanged imported tenancies. Later edits or dependent
records stop undo and are preserved. Repeating undo continues a partial reversal.
Keep a [backup](backup-and-restore.md) when the imported records are in order.

## AppFolio Tenant Directory CSV

In AppFolio Property Manager, open **Reporting → Reports → Tenant Directory**.
Under **Customize**, include `Tenant Name`, `Rent`, `Lease From`, `Lease To`,
`Property Address` and `Email`. Include `Unit` for multi-unit properties.
Select **Do not group rows**, save, then choose **Actions → Export as CSV**.
Export one property owner's residential portfolio at a time, with one primary
resident per lease. [AppFolio Tenant Directory export walkthrough](https://help.pinata.ai/en/articles/9631531-download-tenant-directory-from-appfolio)

In Terrace, open **Move in → AppFolio Tenant Directory CSV**, upload the UTF-8
CSV, enter the property owner's name and email, and confirm the scope. Use the
same source namespace for future files from the same AppFolio account. Preview,
resolve any reported rows, then approve the displayed fingerprint. Use **Continue
approved import** if needed. The journal retains the original file. Each
approval supports up to 100 report rows and 256,000 bytes. For a larger
portfolio, export separate sets of properties under the same namespace.

Terrace uses the reported rent as monthly USD. When the property address and
unit identifier match one existing Terrace unit, the tenancy takes that unit's
address and property time zone. Ambiguous matches, unavailable units and
overlapping leases are held for correction. Without a match, the tenancy keeps
the reported address and unit label and uses the office time zone.
Terrace records the preview time as the local record's creation time.
Keep the address, unit and lease start consistent across exports because they
identify each tenancy. The review reports identical duplicate rows and refuses
conflicting rows for that identity, including disagreements in columns that
Terrace does not import. The preview lists every column kept outside the tenancy
record and counts its populated rows. For example, Terrace uses `Property Type`
to check residential scope and retains phone numbers and market rent in the
original CSV. A missing resident email or lease date requires correction.
Keep open-ended leases out of the batch because a Terrace tenancy requires
a lease end. This imports tenancy records. Vacancies, additional
residents, ownership shares, payment history, opening balances, deposits,
documents and work orders require separate migration steps. The
[example CSV](../fixtures/appfolio-tenant-directory.csv) uses invented data.

API callers send `format: "appfolio-tenant-directory-v1"`, `ownerName`,
`ownerEmail` and `residential: "yes"` with the usual payloads below. Send the
preview's `recordedAt` with its fingerprint and exact CSV on approval.
Continuation and journal commands use the retained job ID.

## Source shape

Use UTF-8 CSV with this header (column ordering may differ, but all columns are
required exactly once; an optional `lease_type` column may be added):

```csv
ref,address,owner_name,owner_email,tenant_name,tenant_email,start_date,end_date,rent,cadence,created_at
```

- `ref`: stable source tenancy reference, up to 100 characters, starting with a
  letter or digit and containing only letters, digits, dots, underscores or
  hyphens. Each reference occurs once in a file.
- `address`: property address, up to 500 characters.
- `owner_name`, `tenant_name`: names, up to 200 characters.
- `owner_email`, `tenant_email`: valid email addresses, normalized to lowercase.
- `start_date`, `end_date`: real `YYYY-MM-DD` dates; end must not precede start.
- `rent`: positive decimal with at most two decimal places, up to
  `1000000.00`, in the row's currency. It becomes integer `rent_cents`.
- `currency` (optional column): empty or `USD` for USD; `AUD` for a historical
  AUD tenancy, which stays AUD and is never converted. The dry run shows each
  row's currency before you approve it.
- `time_zone` (optional column): the property's IANA time zone, for example
  `America/Chicago`; empty uses the office time zone. The dry run shows it.
- `cadence`: `weekly`, `fortnightly` (every two weeks) or `monthly`.
- `lease_type` (optional column): empty or `residential`. Terrace manages
  residential rentals only, so any other value, such as `commercial`, is held as
  an exception in the dry run and never imported as a tenancy; remove that row to
  import the rest.
- `created_at`: the source tenancy record's creation time, expressed exactly as
  an ISO UTC timestamp such as `2026-01-15T00:00:00.000Z`. This preserves the
  complete native row without putting the time of preview into its fingerprint.

The parser accepts LF or CRLF, an optional UTF-8 BOM, quoted fields, escaped
quotes and quoted newlines. Malformed quoting, unexpected or missing columns,
duplicate references and inconsistent column counts are refused. Invalid row
values appear as rejected rows in the dry run; all rejected rows must be
corrected before apply. An upload contains 1–100 records and at most 256,000
UTF-8 bytes. Inputs are CSV text, so original custody means the exact UTF-8
encoding of the submitted text, including BOM, whitespace and line endings.
For a non-UTF-8 export, convert it deliberately before submitting.

Choose a namespace such as `legacy-office-2026`, using the same character rules
as `ref`. Keep it stable for that source system. A native tenancy ID is
`import-` followed by SHA-256 of canonical JSON `[namespace, ref]`. Existing
native tenancies are never overwritten by this kit. A changed source under the
same reference fails rather than silently replacing a tenancy. Preview and
apply must receive the same namespace and exact source; a changed fingerprint
requires another owner review. An erased tenant email cannot be imported again,
including under another namespace.

## Commands and review

All commands use the same owner-only handler behind
`POST /api/commands` with a JSON object:

```json
{"command":"import.preview","csv":"...","namespace":"legacy-office-2026"}
```

Preview returns `kit`, `namespace`, `csv`, `csvBase64`, `fingerprint`, `counts`,
`diagnostics`, `rows`, and `approvalRequired: true`. Each preview row names its
source reference/record number, target ID, normalized native value and rejection.
It is safe to inspect this response without creating a job.

After explicit owner approval, apply with:

```json
{"command":"import.apply","csv":"...","namespace":"legacy-office-2026","fingerprint":"the reviewed fingerprint"}
```

Apply refuses a fingerprint that does not match the newly computed plan. Its
operation key is derived from the fingerprint, so replaying the exact approval
returns the same job rather than creating duplicate tenancies. It returns
`{kit, job}`. Batches contain one tenancy and each request publishes at most ten
batches, subject to the kit's lower D1 request budget. A job can therefore
return `applying` with durable partial progress. Continue that approved job in
a new request without supplying the source again:

```json
{"command":"import.apply","jobId":"job id","fingerprint":"the retained reviewed fingerprint"}
```

The **Continue approved import** form does this. It uses the immutable retained
plan and checks the current fingerprint and current owner authority. Failed or
reversing jobs cannot be continued forward through this command.

Inspect custody or undo:

```json
{"command":"import.journal","jobId":"job id"}
{"command":"import.undo","jobId":"job id"}
```

Journal returns `job`, digest-checked `originals`, committed batch `journal`,
`provenance`, and the destination's `erasureJournal`. Owners can download the
exact retained CSV from the journal. Undo uses strict kit undo for completed
jobs and rollback for partial jobs; repeated calls continue its persisted
reversal. It removes only unchanged imported native tenancies. Every native
column is fenced, including edits that did not increment `version`. Added
charges, proposals, lease history, inspections (and their photos), or maintenance
jobs stop reversal and remain intact. No balance, lease approval, access grant,
message or external handoff is generated by an import. Source originals,
before-images and the journal remain after ordinary undo.

All HTML forms post to `/app/command` with `tab=import`. Approval forms transport
the reviewed source as `csvBase64`, decoded by the same handler, to preserve its
exact line endings through browser form handling. JSON callers use `csv`.

## Authority, archive restore and erasure

Every import entry point requires the installation owner. The kit's SQL
predicate consults the acting operator's durable `oa_operators` row: exact ID,
active status, owner role and current operator version. The kit checks this
again inside publication and read boundaries. Jobs are held by `role:owner`,
so a freshly established owner after archive restore can inspect, continue and
undo restored jobs without adopting the prior owner's operator ID.

`retireTenancy(context, tenancyRow, nativeStatements, checkpoint)` is the
integration seam for full tenancy erasure. The product supplies prepared native
deletes/redactions and portability's redaction checkpoint. Base's
`retireD1ImportCustody` converts them into one atomic D1 batch with import source
redaction, withdrawal of affected original CSV artifacts, permanent source and
target tombstones and an append-only erasure receipt. Mixed-file originals are
withdrawn in full when they contain an erased tenancy. Remaining peer plans and
native tenancies continue to work. A job header holding the exact erased tenancy
ID is retired instead; its receipt explains why it cannot resume or undo.
Erasure is scoped to the native tenancy, so another tenancy's source is not
severed merely because it shares an owner or tenant email. Native intake uses
`tt_erasures` to prevent the erased tenant email re-entering the installation.
The caller's portability checkpoint fences older archives; native row deletion
alone does not provide that guarantee.

Migration `0016_import_kit.sql` adds `tt_tenancies.import_revision` and the full
Base D1 import schema, including chunked originals/plans, provenance/history,
stream/staging/preparation custody, monotonic fences, erasure tombstones,
retirements and the append-only erasure journal. These tables belong in the
product's real archive and erasure inventories. They retain original personal
data until explicit erasure; exporting only `tt_tenancies` is insufficient.

## Source attribution

`src/modules/import-kit/src`, `schema`, `README.md`, `CONTRACT.md`,
`FIXTURES.md` and `extraction.json` are copied byte for byte from the supplied
[Base reference commit](https://github.com/runeditrun/base/tree/fc0e1041efa55771142bbb57c4ab4743147e264d/modules/import-kit),
`fc0e1041efa55771142bbb57c4ab4743147e264d`. Terrace imports the Worker-safe D1 entry point
`src/d1/index.ts`, not the synchronous SQLite entry point. The adapter and
role-based custody follow Base's real `default-seed` people importer at
`src/core/features/people/imports.server.ts`. Product-owned code in
`src/terrace/imports*.ts` supplies CSV parsing, validation, mapping, native D1
statements, owner authority and the review surface.

The migration incorporates Base default-seed migrations
`0018_import_kit.sql`, `0020_import_erasure_append_only.sql`,
`0021_import_preparation_steps.sql` and `0022_import_stream_sources.sql` as a
new Terrace migration, preserving existing Terrace migration history. The
native deletion integration uses Base erasure's `toD1Sql` conversion. No generic
substitute, external provider mock, silent fallback or external call is used.

## Buildium Open API capture

Use this door for a company's supported US residential portfolio records. The
owner's agent saves the JSON arrays returned by the Buildium Premium Open API.
Keep all pages, including eligible past and future leases and inactive records,
and record each request's independent `X-Total-Count`. The fixture was written
against the documented response schemas and contains fictional records.
MOVE-003 still requires a rehearsal with a real redacted customer export, a
permitted capture and independent accounting totals before customer cutover.
[Buildium Open API](https://developer.buildium.com/) ·
[Synthetic API capture](../fixtures/buildium-open-api.json)

A capture file puts the unchanged response arrays under their actual resource
paths. The outer object records the account namespace, capture date, pagination,
and the source facts that require human review. Use a stable namespace for the
Buildium account. This example shows the envelope around one empty response.

```json
{
  "format": "buildium-open-api-v1",
  "namespace": "aster-court",
  "asOf": "2026-11-10",
  "responses": {
    "/v1/rentals": {"total": 0, "pages": [[]]}
  },
  "review": {
    "properties": {},
    "currency": "USD",
    "primaryResidents": {},
    "rentAccountIds": [],
    "activeResidents": {},
    "staffRoles": {}
  },
  "downloadedFiles": {}
}
```

Supply captures for `/v1/rentals`, `/v1/rentals/units`, `/v1/rentals/owners`,
`/v1/leases`, `/v1/leases/tenants`, `/v1/leases/rent`,
`/v1/leases/outstandingbalances`, `/v1/vendors`, `/v1/workorders`, `/v1/files`
and `/v1/users`, plus `/v1/leases/{leaseId}/transactions` for each captured lease.
Use a zero total and an empty page where the source returns no rows. Additional
resource pages are inventoried and held with a reason when no mapping exists.
A missing required resource or a distinct row count that differs from the
source total blocks approval. Overlapping pages with exact repeated IDs produce
a separate exception for each repeated row. Conflicting copies are held.

- Set `review.properties[propertyId]` to the confirmed US `timeZone` and
  `ownershipFrom` date. Give a reviewed `kind` of `condo` or `townhouse` for a
  combined Buildium subtype. A sole owner must be unambiguous in the exported
  associations. Joint and historical ownership need separately reviewed shares.
- Set `review.primaryResidents[leaseId]` to the verified primary tenant ID for
  a multi-resident lease. Memberships come from the lease response and names,
  emails and available co-tenant phone numbers come from the tenant response.
  Fixed standard leases with one supported rent schedule retain their dates,
  exact USD rent and cadence. Reported vacancies stay independent of leases.
- Confirm the account currency in `review.currency` and list the verified rent
  GL account IDs in `review.rentAccountIds`. Terrace accepts USD.
  Simple rent charges and receipts on a reconciled, zero-balance lease appear as
  read-only source history. Arrears, credits, deposits and unsupported journal
  shapes require independent opening and trust-account reconciliation. Terrace
  holds resident access for a lease whose carried account would show an
  unreconciled balance or a security deposit awaiting reconciliation. The
  lease carries its rent amount and cadence. Recurring charge runs require
  separately reviewed native terms.
- Record an already active Resident Center grant under
  `review.activeResidents["leaseId:tenantId"]` with its exact `email` and a
  `reference` to the reviewed access roster. Verify active access independently
  of tenant status, SMS opt-in and pending invitations. Active grants on
  carried current memberships can sign in through Terrace's normal login.
  [Buildium Resident Center](https://help.buildium.com/hc/s/article/Resident-Center)
- Add an owner-reviewed staff mapping under `review.staffRoles[userId]` with
  `sourceRoleId`, `email`, a native `role` and
  `scope: "all-captured-properties"`. Use this mapping only when the source
  account is active, has logged in and its reviewed role applies to every
  carried property. Terrace scopes it to the new portfolio. Unknown scope,
  inactive staff, owner portal access and vendor logins stay in the exception
  receipt. Keep existing authentication configuration for ordinary sign-in.
- Save exact downloaded originals under `downloadedFiles[fileId]` with
  `base64` and the reviewed `kind` of `lease`, `inspection` or `other`.
  Metadata must identify the carried lease, match the original byte count and
  state its media type. Files pass Terrace's native static content check.
  Inspection images and reports appear in Documents as owner-held evidence.
  Missing downloads, external links, structured HappyCo inspections and
  resident file-sharing grants require separate review. Terrace never follows
  source URLs. [Buildium inspection reports](https://help.buildium.com/hc/s/article/How-do-I-inspect-a-property-using-Buildium-s-Property-Inspections-1557492524098)
- A new work order with a carried lease and vendor can be prepared for native
  review. Its title, scope, estimate and due date carry. Source vendor
  qualification, approvals and dispatch do not grant authority in Terrace.

Take a restore point, then upload the capture on **Move in** or call the owner
command door. Maximum capture size is 4 MB and 2,500 rows. In the app, select
the same file again to approve the reviewed result.

```json
{"command":"migration.preview","format":"buildium-open-api-v1","manifest":"exact capture file text"}
{"command":"migration.apply","format":"buildium-open-api-v1","manifest":"same exact capture file text","fingerprint":"reviewed fingerprint"}
{"command":"migration.journal","migrationId":"retained migration ID"}
```

The agent can send the file with the included script. Keep the existing owner
session cookie in a private file and use fresh owner proof for apply. Use an
HTTPS installation origin or HTTP on loopback. The script
prints counts, source IDs, differences, the fingerprint and elapsed time.

```sh
node scripts/buildium-move-in.mjs "$TERRACE_ORIGIN" buildium.json "$OWNER_COOKIE_FILE"
node scripts/buildium-move-in.mjs "$TERRACE_ORIGIN" buildium.json "$OWNER_COOKIE_FILE" --approve "$REVIEWED_FINGERPRINT"
```

The receipt records counts per resource, each row's target IDs or reason,
unmapped field names and each reviewed portal grant. The destination stores the
capture hash and receipt. Keep the raw response files private with the company.
Downloaded originals that were carried stay in native custody. No invitation,
outbound message, payment instruction or session is created. Replaying the
same approved file changes nothing. A changed capture under an already
approved namespace needs separate review. This is a portfolio move-in door.
Full cash, workflow and access cutover remains subject to the migration
contract. Category Excel exports remain a separate source format.

## Move in from Buildium

In Buildium, open **Settings → Export Data → Tenants** to download the Tenants
CSV. In Terrace, open **Move in → Buildium Tenants CSV** as the installation
owner. Use one property owner per batch and keep the same source namespace for
later batches from that Buildium account. Enter the property owner's name and
email, confirm residential rentals with monthly USD rent, and upload the CSV.
Preview the mapped tenancies and resolve row errors before approving. If the job
needs another batch, choose **Continue approved import** in Import history. You
can inspect the exact uploaded CSV and import journal there. Replaying the same
approval adds no tenancies.

The importer records the primary resident's name and login email, fixed lease
dates and monthly rent in USD. The Street Address lines, unit number, city,
state and postal code become the tenancy's address. The import creates tenancy
records without linking them to Terrace properties or units. Terrace uses the
installation's office time zone. The export has no lease creation date, so
Terrace uses midnight UTC on the lease start date for that field.

Preview names every column retained only in the original CSV, including Home
phone, Work phone, Mobile and any additional export columns. The original is
retained byte for byte on approval. Use this importer only for residential
rentals. If a supplied lease, property or rental type is outside the supported
residential scope, the row is held for review.

A file can contain up to 100 tenant rows and 256,000 UTF-8 bytes. Identical rows
collapse. A later batch in the same namespace reports already imported rows. If
a lease differs from its earlier import, review the native tenancy and remove
that row from the new batch. If several different rows in a file name the same
unit and lease start, verify the primary resident and keep only that row in the
import file. Add other residents through Terrace's household screen after
import. Handle leases without a fixed end date, ledger balances, deposits,
documents and work separately.

RentCheck's published Buildium sample maps three tenancies and holds two rows
that share a unit and lease start with another resident in the file.

[Buildium export walkthrough](https://help.getrentcheck.com/en/articles/5379970-downloading-units-and-residents-from-buildium) ·
[Published example with export columns](https://help.getrentcheck.com/en/articles/10168467-uploading-residents-from-a-buildium-template) ·
[Synthetic test fixture](../fixtures/buildium-tenants.csv)

## Documentary shadow rent

The owner opens **Move in → Open shadow rent comparison** to compare one
property-local period with an incumbent source statement. Upload the exact
original bytes, identify their source, and explicitly transcribe each source
row and its native lease identifier. Source values are owner-entered evidence,
not an authenticated extraction. Label test originals **Explicitly synthetic**;
they establish no authentic incumbent qualification.

Each JSON row has `sourceRef`, `tenancyId`, `currency`, `openingCents`,
`chargesCents`, `receiptsCents`, `reductionsCents` and `closingCents`.
All amounts are integer cents, with no rounding or currency conversion.
Use a separate row for each household. An empty lease identifier, missing
source row, duplicate reference, duplicate lease mapping or currency mismatch
stays held. The native side uses the same recorded events and local date
boundaries as the lease statement, including read-only migrated history.

Every difference needs a responsible owner, due date and next action before an
exact documentary review can be recorded. A review with differences remains
held. A match means each lease reconciled separately; offsetting differences
never cancel. Use **Revise comparison** to capture a corrected source or changed
native events. Each capture retains its original hash, mappings and native
snapshot. Previous reviews remain historical evidence and never approve the
replacement. Changing follow-up actions also requires a fresh comparison review.

Only the signed-in installation owner can read originals, capture comparisons
or record reviews. Staff and API credentials cannot use these doors. Originals,
mappings and reviews follow accounting retention and shared legal holds.
Eligible erasure withdraws shared source bytes and prevents re-upload of the
same erased original. Keep a new backup after erasure: its later journal fences
older backups. Readable exports include original files and their hashes.
Restored reviews are documentary evidence only; capture a new comparison using
current statements before reviewing again.

This slice authorizes no cutover date, collecting system, payment, mandate,
schedule change or payout. Authentic incumbent qualification, fees, full owner
statements, bank matching, future schedules, mandate reauthorization, stopping
old collections and duplicate-execution prevention remain outstanding.
