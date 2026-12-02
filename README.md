<picture><source media="(prefers-color-scheme: dark)" srcset="public/brand/mark-dark.svg"><img src="public/brand/mark.svg" alt="" width="54" height="36"></picture>

# Terrace

Residential property management for an independent manager or landlord. Keep tenancies, recorded rent, photographed inspections, reviewed maintenance and owner statements in your own Cloudflare account. MIT licensed.

Terrace records charges and money received elsewhere. It does not yet collect rent, hold or move funds, reconcile a trust account, hold security deposits, screen applicants or syndicate listings to marketplaces. See [ACCEPTANCE.md](ACCEPTANCE.md) for the first release.

## Run an existing checkout

From the checkout root, run:

```sh
rer dev
```

If `rer` is missing, install the launcher with
`curl -fsSL https://runeditrun.com/install.sh | sh` and use
`"$HOME/.local/bin/rer" dev` from the same directory. This opens the branch
you already checked out.

## Clone and run

If you need a new checkout, install Git and run this command to install rer,
clone Terrace and start it. The installer brings its own Node when needed.

```sh
curl -fsSL https://runeditrun.com/install.sh | sh -s -- dev just-every/run-terrace
```

With Node 22 or later, you can also use `npx -y @runeditrun/rer dev just-every/run-terrace`.
See [the run page](https://run-terrace.com/run).

If the runner cannot download the pinned tools, see
[recovering runtime downloads](RUN-LOCALLY.md#recovering-runtime-downloads).

`rer dev` installs the pinned dependencies, prepares a local D1 database and owner, applies migrations and starts the app. Allow several minutes on the first run. Open its `RER_OPEN` link privately: it signs you in as the local owner. Confirm the owner on **Finish setup**, then open Terrace. The link is a credential; do not share it publicly. Local development mail is silently suppressed and sends no external email.

For an installation with your real owner mailbox, run `curl -fsSL https://runeditrun.com/install.sh | sh -s -- install just-every/run-terrace`, then `"$HOME/.local/bin/rer" setup --owner-email you@example.com` from the checkout before the first `rer dev`. The interactive `rer setup` also accepts your mailbox. Do not change an existing owner's identity by overwriting settings.

Stop with `rer dev --stop` (or Ctrl-C). Rerunning `rer dev` reuses a compatible running instance. Stop dev or preview before a build or verification. If a command times out, repeat it and follow its recovery message; do not reset data to repair a startup.

## Try a disposable workspace

From the checkout, stop dev before starting the demo:

```sh
rer dev --stop
rer demo
```

`rer demo` runs in the foreground; keep that terminal open. It starts a fresh signed-in **Terrace Demo**, with eight tenancies, rent history, reviewed decisions, photographed inspections and maintenance. Stop it with `rer demo --stop`; each launch starts fresh. [DEMO.md](DEMO.md) describes isolation and real-read / mocked-send behavior.

## First working cycle

1. **Tenancies → Add a tenancy.** Enter the address, owner and tenant names/emails, lease dates and rent cadence. The chosen tenancy carries into its selected screen. Prepare a renewal with its source reference; approve the exact proposed terms in **Prepared decisions**. Previous terms remain in the archive.
2. **Rent & arrears.** Select the tenancy. Add a charge with a unique reference. Record an amount already received in your external system, with its date and unique bank/receipt reference. A receipt cannot exceed a charge's remaining balance. Use **Reduce an incorrect charge** for an explained correction. Prepare an arrears follow-up and approve it on **Tenancies**. No follow-up email is sent automatically. Download a period **Owner statement** CSV; its opening and closing amounts are rent receivables, not owner disbursements. In **Properties → Delinquency → Compare arrears options**, enter dated turnover assumptions to compare a payment plan, a pay-or-quit notice and waiting. The notice estimate uses the property’s active reviewed rule pack. **Prepare recommended draft** saves a pending decision on Tenancies for human review.
   For security deposit installments already received outside Terrace, approve the signed lease version and designate the property’s primary deposit account in **Trust accounts**. Record each installment on the tenancy’s **Security deposit** section. The tenancy shows the remaining signed amount and recorded liability. The resident can open their receipts in the portal.
3. **Inspections & maintenance → New inspection.** Save a date and notes, upload a JPEG/PNG up to 1.5 MB, then complete the inspection. At least one photo and notes are required. Prepare maintenance with its vendor, due date and estimate. Approve the exact work and checklist, then choose **Dispatch approved work by email** to send through your installation mail provider. Record sourced technician replies and human escalation for missed commitments. Local dev and demo suppress mail: dispatch cannot reach provider acceptance, so technician replies and escalation cannot be tried there. To try those controls, use a deployed installation with a verified sender and mail API key as described below, dispatch approved work, then record the externally received reply. Provider acceptance does not confirm delivery or resolution. You can also download the `.eml` packet, send it in your email client and record that external handoff. The approval snapshot and photo fingerprint are retained.
4. **Move in.** Preview and approve a [Buildium Open API capture](docs/move-in.md#buildium-open-api-capture) to move a residential portfolio and its reviewed active access. Upload an [AppFolio Tenant Directory export](docs/move-in.md#appfolio-tenant-directory-csv) or paste a [Terrace tenancy CSV](docs/move-in.md#source-shape). Use a stable namespace, preview the rows and approve their displayed fingerprint. Inspect the journal and original, or undo the import. Undo stops if a tenancy acquired rent, inspections, maintenance or later edits.
5. **Data & access.** Download an installation backup and record the running source commit. Restore into a separate empty checkout of that commit by following [backup and restore](docs/backup-and-restore.md). The owner records and reviews resident access/erasure requests and legal holds. Eligible lease evidence is deleted; accounting identity stays through its retention or hold, and financial evidence is then retained under an opaque alias. Download a new backup after erasure and restore that newer backup. Supplying it as a later journal blocks an older archive that contains erased records; it does not filter those records out and restore the rest.
6. **Properties → Owners.** Review a completed month after signing off on its bank reconciliation. Publish the monthly statement to the owner portal with fees, repairs, reserves and authorized invoice originals. Corrections create a new version alongside the original. [Monthly owner statements](docs/rent-and-statements.md#publish-a-monthly-owner-statement)

6. **Publish a vacancy.** In **Properties**, open **Manage vacancy** for a unit. Enter the approved rent, fees and availability, add photos with descriptions, and save a private preview. Publish to your installation’s `/vacancies` board and share the unit link. Enquiries appear in **Prospects**. Recording a current or scheduled lease withdraws that unit from the board.

Owners control imports, backup, restore, erasure and operators. Admins are property managers: they record rent and inspections and approve proposals. Members can read the portfolio and prepare proposals only. Invite people in **Data & access**. Company agents use the [shared door](docs/agent-door-adoption.md) under signed policy; native command credentials retain their read/prepare limits. A person's owner/admin account performs native approval.


## Offer a vacancy showing

In **Prospects**, open **Vacancy showings** on an open prospect record. Choose a vacant unit on that property and add one or more windows using the property’s local time. Copy the private link and share it with the prospect. They can book, reschedule or cancel in their browser. The prospect record shows the resulting booking history.

## Review setup readiness

The installation owner can open **Data & access → Setup readiness** at
`/app?tab=settings` to review required provider agreements, onboarding and
entitlements, available implementations and native distribution gaps. This
section reads current setup information and offers no activation controls.
Configured credentials, a successful exchange and owner-reported entitlement
leave agreement verification and activation readiness unverified.

The same section shows enforced attachment and archive byte ceilings, dated
owner cost assumptions and official pricing sources. Saving an assumption in
Integration diagnostics updates its displayed amount and date; it does not
verify a contracted price or measured billing. Storage and external fees remain
unknown. SAFE-009 target bounds are shown separately from unavailable hosted
reference measurements; local readiness runs establish no qualified capacity.
The authenticated owner-only read endpoint is documented in [API.md](API.md).

## Adapt your checkout

[Adapt Terrace](docs/adapting-terrace.md) walks through an installation brand,
a custom field and filtered CSV, and a property-scoped workflow. The
[Atlas Robotics example](examples/atlas-robotics/README.md) provides a concrete recipe.
The [Harbour & Vine example](examples/harbour-and-vine/README.md) uses the [adaptation guide](docs/adapting.md) for a two-site Melbourne business with staff accommodation.
[Handover](HANDOVER.md) points to local checks and the recovery procedure.

## Backup, restore and checks

The browser accepts restore uploads up to 20 MB. The CLI supports larger
archives from a local installation. Stop local dev before CLI data transfer.
For a hosted installation, download its backup from **Data & access**.

```sh
rer export --output exports/terrace.rer
# In a separate empty destination at the backed-up source revision:
rer import --input /absolute/path/terrace.rer --yes
# When the source has since erased data:
rer import --input /absolute/path/old.rer --journal /absolute/path/later.rer --yes
rer verify
```

Archives include all product tables, original import bytes, journals and photograph BLOBs. Auth sessions, credentials, development outbox and private configuration are excluded. Restore preserves the destination owner and refuses a nonempty product destination, corrupt archives and a supplied erasure fence. Keep backups private. An offline archive cannot know about a later erasure unless you supply the later journal. `rer reset --yes` removes local data and settings; export first if they matter.

Verification builds the app, typechecks it and runs the public-door product journeys, run-site assertions within the emitted-app journey after its single site build, plus the emitted-Worker runtime and ordinary email-link checks at the mail provider boundary. Build and deploy do not run tests. The test cap is 200. Verify runs the push shards on branch pushes and manual dispatch, and the full plan on release-tag pushes (`v*`). Nightly journeys calls Verify with the full plan on its nightly schedule and on manual dispatch. That plan includes the SAFE-007 clean-install and reviewed-upgrade journey, the OPEN-001 published command journey and the REPORT-005 native custom-report journey. See [VERIFY-WORKFLOW.md](VERIFY-WORKFLOW.md) for how to declare and run shards. `rer describe`, `rer check --profile first-party` and `rer doctor` explain the declared operations and local setup.

## Deploy to your Cloudflare account

Use the RunEditRun Cloudflare account for this seed's managed deployment. Your own fork can be installed into your own account. No domain is needed for a workers.dev deployment. The Worker/project/database/package identifiers in the committed declarations are stable; do not rename them during deployment.

1. Finish `rer setup` with your real owner email. Commit any intentional source/branding changes; real deploy refuses dirty tracked files.
2. Review [Cloudflare hosting pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 storage pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [Resend email pricing](https://resend.com/pricing) before connecting them: those providers bill your account. Terrace has no author license key, paid gate, unit/seat cap or per-payment fee. Real deploy prints these disclosures before provider credential validation. Obtain a Cloudflare API token scoped to the target account. For email sign-in, set `MAIL_PROVIDER` to a supported provider and supply its verified `MAIL_FROM` and private `MAIL_API_KEY`. To turn off outbound email, set `MAIL_PROVIDER=none` and leave mail credentials unset. See [the operating guide](OPERATIONS.md#hosted-delivery) when switching an existing deployment.
3. Provide `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OWNER_EMAIL`, `SESSION_SECRET` and `SETUP_TOKEN` in the deployment process's private environment. Session/setup values must be private random secrets of at least 32 characters. RER's deploy kit names any missing inputs. Never paste secret values into command history or Git.
4. Validate and then deploy:

```sh
rer deploy --dry-run
rer deploy
```

The dry run builds and validates without contacting providers. Real deploy provisions declared D1 resources, applies migrations, uploads the Worker/assets and checks deployment identity and asset health. Keep the returned workers.dev address. On a new installation, follow the deployment output to claim the owner and finish setup. With outbound email turned off, run `rer signin` from the deployment checkout using the same Cloudflare credentials. If you deployed to a named environment, pass the same `--environment NAME`. Follow the one-time link privately and confirm in the browser.

The static run site includes the Terrace homepage, `/run` instructions and repository Markdown guides. Build it with `rer build --site`. The public site is at https://run-terrace.com and updates automatically through GitHub Actions on pushes to `main`. Email delivery remains unverified.

## Reviewed upgrades

Back up first and merge the chosen upstream commit in a separate review installation, preserving owner changes and private configuration. Follow [the upgrade and diagnostics guide](docs/upgrades.md) before changing a live installation.

## Source

Foundation: `runeditrun/base` `fc0e1041efa55771142bbb57c4ab4743147e264d`. Package-mode CLI: the exact `@runeditrun/rer` devDependency in `package.json`. `base-copies.json` records the vendored runtime copies. [SOURCE.md](SOURCE.md) records the Base and sibling reuse. Terrace uses one set of tokens (lavender paper, navy ink and the violet ramp of its stepped-blocks mark): its palette in `public/fonts/fonts.css` and the `--rer-*` theme tokens Base's installer reads in `public/rer-theme.css`, and self-hosted Geist, Figtree and JetBrains Mono ([public/fonts](public/fonts/README.md)) across its run site, setup, sign-in and server-rendered app.

The explicit OPS-003 installed-container cadence journey is `node tests/workflow-cadence.mjs` on a clean committed checkout. It builds the production container artifact and waits for two real hourly Cron deliveries (up to 125 minutes), without direct dispatch or a fake clock; it is deliberately outside push Verify. Its private local results name the candidate SHA. This does not measure Cloudflare hosted trigger delivery.

## Capacity readiness

SAFE-009 remains partial. On a clean committed checkout, `node tests/capacity.mjs` creates a disposable local Worker and D1 with 500 units, 60 properties, 600 leases (including 50 past and 50 future leases), 150 dated owners, 1,200 residents, 250 vendors and 24 months of rent history, all through public commands. It checks the counts and measures local rent posting, as-of rent roll and delinquency, including a duplicate-run check. `CAPACITY_RESULT` selects a private receipt file outside the repository; the receipt records date, commit, counts and measured times. This journey runs separately from push Verify.

These are local readiness measurements. They do not prove the required Cloudflare reference deployment, bank auto-matching, three-way reconciliation, complete owner statement batch or staff and portal p95. `node tests/capacity.mjs --require-reference` fails while those required measurements are absent. ACCT-006 and ACCT-012 still need their operating foundations before a full reference capacity receipt and setup disclosure can be claimed.
