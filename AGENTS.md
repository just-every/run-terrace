# Terrace: agent instructions

Terrace is a Run Edit Run seed at just-every/run-terrace with the run site run-terrace.com.
Run commands from the seed root. In a package-pinned seed, `rer VERB` means
`npx -y --cache .rer-home/npm @runeditrun/rer@PIN VERB`, where `PIN` is the
exact `@runeditrun/rer` version in `package.json`.

## Launch for review

Run `rer dev` for a local look. It sets up a fresh checkout on its own.
Share the ready address and keep `RER_OPEN`, a sign-in credential, private to
the owner. Stop with `rer dev --stop` before building or verifying.

## Set up for a company

Run `rer install`, then `rer setup --answers PATH --non-interactive` with
a private mode-0600 JSON file keyed by `rer-setup.json`. Use the company's
approved details and owner mailbox. Keep answers, credentials and sign-in
links out of Git and logs. Use `rer dev` to check setup and sign-in locally.
Follow [bring-it-up](https://github.com/runeditrun/agent-harness/blob/main/skills/bring-it-up/SKILL.md)
for handover and owner approvals.

## Change, deploy and prove

Read `CONTRACT.md` and the seed notes below. Change the UI, rules, schema or
infrastructure to meet the company’s requirements. Run typecheck, the tests
your change touches and `rer build`. Exercise the affected journeys. CI runs
`rer verify`. Use the owner-approved account and settings for
`rer deploy`. After an authorized deployment, run `rer smoke` against that
environment and check the declared job and its cleanup. Use synthetic records
and local mail sinks during development. The owner handles provider sign-in
and payments.

Every private route and server function checks the native session and role
itself; a route guard is not enough. A lookup by a request-derived name uses
`Object.hasOwn`. Deploy secrets and mail settings go in a private mode-0600
`--env-file`, never in deploy.json or on a command line.

## Take an update

Follow [take-update](https://github.com/runeditrun/agent-harness/blob/main/skills/take-update/SKILL.md)
to merge the release tag and rehearse schema changes on restored data.
For a rer pin move, run `node /path/to/base/foundation/pin-move.mjs --to VERSION`
from the seed root. Review the reported migrations and run the door tests.
Regenerate the edition source lock after the last source or documentation change.

## Agent door and data

Keep the shared [agent door](https://github.com/runeditrun/base/blob/main/modules/agent-door/ADOPTING.md)
and its declared conformance journey current with the rer pin. Enforce live
authority, scoped grants and consent at the server. Require native human
approval when the door declares it. Preserve audit and erasure guarantees.

Keep applied migrations byte-for-byte and put schema changes in new numbered
files. Back up before destructive work and rehearse restore in an empty
destination. Use the product’s signed-in move-in flow to review and reconcile
incoming records. Keep exports private and follow
[backup-and-restore](https://github.com/runeditrun/agent-harness/blob/main/skills/backup-and-restore/SKILL.md).

<!-- The sections above are Base's, regenerated from Base's foundation/template/AGENTS.md. Everything below is this seed's own and is kept as it is. -->

## Terrace

Lander-Regenerate: node scripts/contract-docs.mjs write

Read [README.md](README.md), [CONTRACT.md](CONTRACT.md) and [ACCEPTANCE.md](ACCEPTANCE.md).
Use the answers declared in `rer-setup.json`. `OWNER_EMAIL` identifies the owner.
`APP_NAME` and `PRIMARY_COLOR` set the installation branding in `src/branding.json`.
First content takes optional public description and hours via the answers file’s
company object. See [company setup](RUN-LOCALLY.md#set-up-for-a-residential-management-company).
Use the local mail sink for tests. Keep hosted mail settings in the private env
file described in [OPERATIONS.md](OPERATIONS.md).

Follow [Adapt Terrace](docs/adapting.md) for company changes and
[Reviewed upgrades](docs/upgrades.md) when taking a release. Preserve the
installation's branding and private configuration. Keep the published Worker,
database and package identifiers stable.

The [agent door](docs/agent-door-adoption.md) declares its tools and scopes in
`agent-surface.json`. A native operator approves the exact prepared revision.
Agents may prepare drafts under current grants and consent. Keep delivery and
money movement outside agent tools. Preserve recorded receipts and journal
entries and correct them with reversals.

Keep exports private. Rehearse a restore in an empty installation and keep
the later erasure journal with recovery material. Follow
[Backup and restore](docs/backup-and-restore.md).

Run `pnpm run test:terrace` for product journeys. Keep the suite below 200 tests.
After changing the contract, run the generator above and
`node scripts/contract-docs.mjs check`. Finish with
`node scripts/edition-authoring/cli.mjs lock`.
