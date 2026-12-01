# Harbour & Vine

Harbour & Vine has 18 staff across its Fitzroy and Carlton wine bars and
bottle shops in Melbourne. It keeps two furnished staff flats for new starters
and staff relocating between sites. The operations manager coordinates keys,
cleaning and readiness with the two venue leads. This example uses Terrace for
that accommodation register. Staff occupancy agreements, rent and tenancy
compliance stay in the business's existing systems.

## 1. Apply the brand

In a disposable Terrace checkout, from its root:

```sh
rer dev --stop
node examples/harbour-and-vine/apply-brand.mjs
rer dev
```

The script applies the example's name and burgundy accent (`#65263F`) and adds
the accommodation wording and Melbourne time zone. It refuses to replace
other existing customisations. Check the installed Lobby. Open the private
`RER_OPEN` link before checking sign-in and finishing any remaining local
owner setup. The three source files the script
writes are `src/branding.json`, `src/workspace.json` and `public/rer-theme.css`.

## 2. Record and find the flats by venue

1. In **Properties**, add portfolio **Staff accommodation**. Add **Fitzroy staff
   flat** at **12 Sample Lane, Fitzroy VIC 3065** and **Carlton staff flat** at
   **8 Example Lane, Carlton VIC 3053**. Use **Condo** and **Melbourne (staff
   accommodation)** for each. The addresses and accommodation records are
   fictional.
2. Add unit **1** with one bedroom and one bathroom to each property. Leave
   market rent blank. Set **Rentable** to **No** because the business uses these
   as staff accommodation. Melbourne property time applies to the operational
   records.
3. Open **Properties → Custom reports & documents**. Define a **property**
   field in **Staff accommodation** with key `venue_served`, label **Venue
   served**, and type **select**. Use `["Fitzroy","Carlton"]` for its choices and
   `["portfolio_manager","maintenance_coordinator"]` for allowed staff roles.
   Require a value when recording it. Use **Route key and cleaning handovers
   to the correct venue lead** as the change reason.
4. Under the field card, **Record a value** for each property. Select its venue,
   leave version at 0, and use **Staff housing register** as the source.
   **Fields and values** now lists the two assignments.
5. Save a property report **Staff flats by venue** with the same portfolio and
   staff roles, and paste [venue-report.json](venue-report.json) into the report
   specification. Use **Find flats by operating venue** as the definition reason.
   Choose **Run report**. Search for `carlton` and use **Export these results as
   CSV**. The table and CSV contain the Carlton flat and its assigned venue.

## 3. Adopt the key and cleaning handover

In **Properties → Workflows**, create a **Unit turn** template named **Staff flat
handover**. Use the installation owner as the escalation contact for the
trial. Paste [turnover-steps.txt](turnover-steps.txt) into **Steps** and record
**Accommodation handover procedure** as the reason. Use both properties under
this template by leaving the property filter unset in this dedicated workspace.

On the vacant Carlton unit, enter yesterday’s Melbourne date in **Check-out
date** for this trial and choose **Open make-ready board**. Select **Run now**
under **Workflows → Sweep** if a scheduled sweep has yet to start the run.
The first task is due on the current Melbourne day. Record completion with a
key-register or photo reference. The second task is due one Melbourne
calendar day after you record the first completion and tracks cleaning and
the handover log. The standard make-ready board supplies the vacancy trigger.
Leave it open for this trial, which tracks completion in the workflow.

The [adaptation guide](../../docs/adapting.md) documents the reusable settings,
permissions and report behavior.
