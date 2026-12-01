# Adapt a Terrace installation

Start with the [checkout launch](../README.md#clone-and-run) and finish owner
setup. Use a disposable checkout and local data to try an adaptation. Keep
source settings in your fork and retain the database settings with your
installation backup. [Reviewed upgrades](upgrades.md) explains how to keep both.

The [Harbour & Vine example](../examples/harbour-and-vine/README.md) works
through the branding, custom report and workflow below.

## Installed name, accent and wording

- Set `name` in `src/branding.json`, or use **Application name** during fresh
  setup. The Lobby, staff sign-in, setup and signed-in app use this name.
- Change `--rer-accent` and `--rer-accent-text` together in
  `public/rer-theme.css`. These literal color tokens control the filled
  buttons on those surfaces and take precedence over `primaryColor`. Choose a
  pair with at least 4.5:1 contrast. Keep `primaryColor` in `src/branding.json`
  aligned for the installer. Separately edit `public/fonts/fonts.css`
  if you want to replace the broader seed palette.
- In `src/workspace.json`, set `lobbyDescription` for the public Lobby and
  `appDescription` for the signed-in app header. Use plain text. An empty
  object uses the seed's default wording.

Restart `rer dev` and check the installed root. Open the private `RER_OPEN`
link before checking the local `/signin` and `/app` pages. The
`RER_SITE` address is the seed's run site and has its own homepage content.
For installations linked to Business, adopted settings can override the
display name at sign-in and setup. [Business settings](../src/modules/business-settings/README.md)
documents that separate runtime integration.

## Property time zones

New lease and office operations follow the US and USD rules in [PORT-001](../CONTRACT.md).
To use property and unit records for operational work elsewhere, add an
IANA time-zone-to-label map as `propertyTimeZones` in `src/workspace.json`.
The **Add a property** form and `property.add` accept those zones. The stored
zone drives property-local dates for vacancy and unit turn workflows. A vacant
operations-only unit can open a make-ready board from its recorded check-out
date without a lease in Terrace.
Units in these additional zones cannot take a new tenancy or a transfer.
Existing historical tenancy CSVs continue to support explicit AUD and IANA
time zones under the [move-in contract](move-in.md).

## Define, search and export a custom field

1. Open **Properties → Custom reports & documents** (`/app?tab=custom`).
   An owner or an in-scope portfolio manager can define a field on a
   property, unit or owner in a portfolio. Use a stable lowercase key such as
   `venue_served`. For a **select** field, enter a JSON array of allowed values.
2. Under **Fields and values**, open the field's **Record a value** form.
   Choose a subject, give the value and its evidence reference, and use
   version `0` for a first entry. Use the displayed version for revisions.
   The field card lists recorded values and sources. Marking a field required
   applies to value recording and permits existing subjects with no value.
3. Under **Save a custom report**, use the same portfolio and record type.
   Select each field by its stable key. For example, enter
   `{"columns":[{"key":"venue","label":"Venue served","field":"venue_served"}]}`.
   Terrace supplies the Subject column. The report and the fields have their
   own allowed staff roles. Both are restricted further by native access and
   portfolio scope. The owner retains access.
4. Choose **Run report**, enter a term in **Search report**, then choose
   **Export these results as CSV**. Search matches the subject label and
   displayed columns, ignoring case. The export has the same matching rows and
   source lineage. The saved report card's **Export CSV** exports the full
   saved report. Use `filters` in the [report specification](../API.md#governed-custom-fields-reports-and-documents-report-005)
   to make a filter part of the saved definition.

## Change a workflow

Open **Properties → Workflows** (`/app?tab=workflows`). An owner or
every-portfolio manager can create a versioned template for leasing, renewal,
rent reminders, delinquency or unit turn. Choose an eligible escalation
contact. A basic step is `task | title | days until due`, with an optional
assignee ID as a fourth separator-delimited field. Enter one step per line.
Set an optional property filter to limit where the template applies.

To try a unit turn, open a make-ready board for a vacant unit in **Properties**,
then return to **Workflows** and choose **Run now** under **Sweep**. The run appears with
its first due date and instructions. Record the source of each completed step
in the run. Use the run history to verify the change without contacting anyone.
The normal scheduler can also start matching runs. A repeat sweep does not
duplicate a run, and editing a template does not rewrite an existing run.
[API.md](../API.md) lists the command fields.
