# Changes

## 0.1.14 — 2026-12-27

Compare rooms counts items flagged for a visit separately from comparisons nobody has reviewed yet, and counts each item once in the open total. The counts, the visit flags and an unsaved changes notice are right again when you return to the page with choices still filled in. The maintenance draft links back to all reviews and visit flags.

Terrace does not judge the pictures. A person decides whether two originals show the same side and area. A condition recorded as unknown still needs a visit after a review.

Keep rer 0.2.241 and existing installation settings. No new migrations.

To go back, serve v0.1.13 again on the same data and settings. Inspections, originals, saved reviews and draft checklists stay and still show. The separate counts, the Not reviewed label and the unsaved changes notice go away until you update again, and v0.1.13 can show an old visit count after you return to a page with unsaved choices.

## 0.1.13 — 2026-12-27

Compare entry and exit originals side by side, distinguish changed conditions from incomplete or contradictory evidence, and save selected observations as a single draft checklist.

Keep rer 0.2.241 and existing installation settings. No new migrations.

To go back, serve v0.1.12 again on the same data and settings. Inspections, originals and saved checklists stay in the database, but v0.1.12 does not show a saved checklist or the side-by-side comparison. They appear again when you return.

## 0.1.12 — 2026-12-17

Rent & arrears opens with nine forms folded away so you can see charges and receipts. Open one form at a time and switch between them without losing entries on the page. On phones, the tenancy picker shows the name first and the charge picker shows the amount first.

Before updating from 0.1.11, back up with `rer export` and rehearse restore on a separate copy. Preserve settings, private configuration and local edits. Rebuild with rer 0.2.241. No database migrations are required. Check Tenancies and switch between forms in Rent & arrears. For rollback, rebuild v0.1.11 with the same settings and data.

## 0.1.11 — 2026-12-12

A paired Business can verify the active Terrace owner with a signed request and retire an individual agent access token. Installation backups retain token denials and omit installer grants. Installer grant issuance remains closed. Two new tables support owner mailbox verification and local mail authority.

Before updating from 0.1.10, use `rer export` and rehearse restore on a separate copy. Keep settings, private configuration and local edits. Use rer 0.2.241 and apply migrations 0125 through 0128 in order. Sign in and verify the owner and portfolio.

## 0.1.10

- Keep long backup and restore commands within the guide at desktop and phone widths.
- Pin rer 0.2.208. A Business-paired self-hosted deploy keeps the pairing settings, and `rer deploy` prints the deploy route this release can take.

## 0.1.9

- Pin rer 0.2.192 and refresh the agent door and Business settings from Base. The two additive migrations provide replay custody and Business roster retirement storage.
- Enable linked identity-provider sign-in with the installation key. Migration `0124_dependency_keys_sealed.sql` prepares storage for sealed dependency keys.
- Check owner mail during deployment smoke through Terrace’s ordinary sender. Explicit mail-off reports the check as skipped.
- Set up a company with a resident and leasing page and an editable office profile. Office description and hours are optional.
- Inherit Base’s instructions for setup, changes and upgrades. Terrace’s notes identify branding answers, MCP tool scopes, human approval and private backup and restore.

## 0.1.8

- The signed-in header, resident and applicant portals, browser titles and the installation's email subjects use the installation name from src/branding.json, not Terrace. Long names wrap.
- Pins @runeditrun/rer 0.2.159, which binds the Business relay (MAIL_RELAY_URL and sender) on deploy.
- Track approved rent payment plans, resident agreements and dated installment receipts in Delinquency. Migration `0119_rent_payment_plans.sql` preserves plan terms and covered charge baselines.
- Reverse a duplicate or mistyped security deposit receipt (`deposit.reverse`, **Reverse this receipt** on the tenancy page): the receipt stays, each owner's inverse entry posts to the deposit account, the obligation frees for the real installment and the resident portal shows the receipt as reversed. Migration `0121_deposit_receipt_reversals.sql`.

## 0.1.7

- Update to RER 0.2.153: an outside agent deploys with `mail.sender`'s answer in an owned 0600 `--env-file` and edits nothing. `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_RELAY_URL`, `TEXT_RELAY_URL` and `MAIL_API_KEY` are bound as given, so relay sign-in mail no longer answers `mail_unavailable` (0.1.6 dropped `MAIL_RELAY_URL`).
- `OPERATIONS.md` ("Where mail settings go") and `AGENTS.md` say mail settings go in the env file, never `deploy.json`.

## 0.1.6

- Host Terrace with `MAIL_PROVIDER=none` and use `rer signin` for owner access.
- Update to RER 0.2.144 and adopt Base's authenticated MCP discovery, policy renewal and Business decision relay. Migration 0118 adds the relay without changing existing audit records.

## 0.1.5

Terrace's work since 0.1.4 (25 Oct), released so its demo opens current code. 37 migrations are added (0077_action_requests.sql … 0117_repair_mail_events.sql, all listed in RELEASE.json); the RER CLI pin is 0.2.91.

- Owner set-up: owner-only operating-risk observations, setup requirements, costs and capacity gaps, with read-only refusals for mutation requests.
- Switching: public switch checklists list source areas, incumbent workflow gaps and official documentation access limits.
- Money: shadow rent activity and signed corrections fixed; shadow reviews are invalidated when financial events change; a payment lookup timeout stays durably uncertain; protected metadata is redacted in charge previews.
- Agent door: the core agent door is adopted with native prepare authority, conflicts, local pause and client revocation.
- Privacy and restore: erased repair callbacks stay inert, held office print batches survive tenancy erasure, and the owner email stays in deployment secret custody.
- Accessibility: keyboard focus recovers in collapsed form validation, and work and history actions are at least 44 pixels on phones.

## 2026-10-24

- REPORT-006: apply the approved per-send owner approval and snapshot custody riders. Adopt retention until explicit owner deletion; add audited legal and accountant holds and releases, atomic hold-blocked snapshot deletion, and replay prevention after deletion. Migration 0076 preserves existing frozen statements; snapshots and custody records remain installation-only.

- REPORT-006: add explicitly reviewed owner statement links through existing portal rights, frozen statement checksums, durable send claims, safe retries after definite refusal and staff-recorded delivery or bounce evidence with next actions. Keep remaining report-kind recipient delivery and reference batch proof partial. Private snapshots and events remain outside archives; existing generation receipts remain portable. Migration 0075 adds installation-local delivery records without changing existing schedules.

## 2026-10-22

- LEASE-012 / REPORT-003 verification repair: date each renewal scheduling event in its property's time zone so the as-of property report retains it when the office is on a different day.

- PORT-008: apply ct authority and content wording; let scoped operators read active pack values and held reasons, and portfolio managers propose jurisdiction for owner confirmation. Keep counsel contents/templates, complete engines and operating-command enforcement explicitly partial.
- OPS-003: escalate live runs of revoked configurers to the owner; retain partial status pending hosted Cloudflare Cron cadence measurement. PORT-004: clarify the inclusive property-local leaving day.

- OPS-003: add an hourly, configuring-person-fenced workflow sweep with atomic replay receipts and pending WORK-010 orders. Record existing prospect and renewal sends against live workflow contact limits, retain per-recipient provider answers, pause on uncertainty and support explicit manager review of interrupted sends.

## 2026-10-20

- REPORT-002: add as-of household aging, dated-owner filtering, private source CSV and scoped operational follow-up assignments with retained custody and honest missing-workflow labels.

- REPORT-003: add scoped leasing-performance reports with dated occupancy/vacancy sources, source conversion and drop-off, recorded renewal retention, market-rent assumptions and honest receipt/listing coverage.

## 2026-10-19

- State that Terrace is for residential rentals only (no commercial leases, CAM reconciliation or HOA dues) on the first-run Tenancies page, the Move in screen and the getting-started guide. Terrace tenancy CSV v1 accepts an optional `lease_type` column: empty or `residential` imports, any other value is held as an exception. Files without the column are unchanged.
- Carry the approved homepage look through the app: top tabs under the stepped-blocks lockup, heavy Geist titles with the violet stop, quiet 1 px fields with a violet focus ring, navy pill actions, US dates.
- Open Tenancies on the month: October's recorded rent against what is due with a dated month track, the renewals, follow-ups, maintenance and inspection drafts waiting on a person (approve or reject a renewal or follow-up from its card), and the rent roll grouped by property with each tenancy's standing this month.
- Show a tenancy's rent and work beside its decisions, operator names instead of ids, and the sign-in and setup frames in the same look. The app's styles are split into shell, controls, content, home and pages sheets.
- Seed the demo's rent on the 1st of each month and add Units 1C (renewal) and 5A (unpaid) and the 3A sink repair from the homepage's October.
- Lead "Waiting on a person" with the most pressing item of each kind (earliest lease end, follow-up, due date or draft). Show people's names on Inspections & maintenance. Let the phone tab strip run into an edge fade so Move in and Data & access read as there. Stack erase rows on phones. Give the empty state a display headline, example placeholders and the month by name. Demo ledger references use the unit ("4C-2026-10", "BANK-77122").

## 2026-10-18

- Build the owner-approved run site from the 17 Oct design desk: the dusk-building hero, one manager's October in ten sections, the closing rooftop, `/docs` and `/run` in the same look.
- Replace the mark with the stepped-blocks mark (three violet bars) as flat SVG, hand-tuned 16 and 32 px favicons with a dark variant, ICO, PNG icons, apple-touch icon and share image, in the site, Lobby, sign-in and app.
- Retheme the shared tokens to lavender, navy and violet with self-hosted Geist, Figtree and JetBrains Mono.
- Show US money and wording: USD amounts, "Every two weeks", vendor fields, and US sample tenancies in the demo and the CSV fixture.

## 2026-10-15

- Carry Terrace’s front-verandah design through the public run site, on-site Markdown guides, sign-in, setup, Lobby and app.
- Open the portfolio through linked tenancy rows and keep every existing form and command. Stack rent ledger rows on phones.
- Add the guarded run-site workflow with deployment off. Update the exact RER package pin to 0.2.19.
