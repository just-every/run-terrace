# Terrace handover

Start an existing checkout with `rer dev`. The [local operating guide](RUN-LOCALLY.md)
covers startup and state. The [README](README.md) walks through the first
tenancy, recorded rent, maintenance and data custody. The
[contract](CONTRACT.md) and [acceptance view](ACCEPTANCE.md) record the current
guarantees and open scope.

Use [Adapt Terrace](docs/adapting-terrace.md) to choose where source branding,
custom fields, reports and workflow templates belong. The optional
[Atlas Robotics recipe](examples/atlas-robotics/README.md) uses fictional
Seattle staff housing. A fresh installation starts empty.

Before an upgrade, keep the installation archive, exact source commit and
private configuration. Follow [Backup and restore](docs/backup-and-restore.md)
and [Reviewed upgrades](docs/upgrades.md) to rehearse in a separate store.
Rebind restored workflow templates to current operators and review open runs
before the first routine sweep.

Run `pnpm run test:terrace` for the product journeys and `rer verify` for the
full plan. [Verify workflow](VERIFY-WORKFLOW.md) lists the browser
prerequisites and the nightly installation and upgrade checks.
