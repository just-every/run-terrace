# Terrace handover

Start with [README.md](README.md) and [AGENTS.md](AGENTS.md). The
[Northwind Freight example](examples/northwind-freight/README.md) shows
installation branding, a governed unit report and a portfolio-scoped
turnover. [CONTRACT.md](CONTRACT.md) and [ACCEPTANCE.md](ACCEPTANCE.md)
record the scope and evidence for each product guarantee.

## Launch and verify

Run `rer dev` from the existing checkout. Open the private owner handoff on
the computer running the browser, then finish setup. To test as an invited
teammate, use a second browser profile and follow the
[local sign-in steps](docs/roles-and-erasure.md#exercise-a-scoped-teammate-locally).

If the runtime or package manager download fails, use the exact Node version
in `.node-version` and the pnpm version in `package.json`. In a Cloud shell
with working npm registry access, those pins can be provided for this launch:

```sh
export PATH="$HOME/.local/bin:$PATH"
npm exec --yes --package=node@22.20.0 --package=pnpm@10.12.4 -- rer dev
```

If a Linux container leaves a temporary Worker process unreaped during setup,
use a container with an init process or run `tini -s -- rer dev` when Tini is
available. Resume the same checkout to keep the saved local setup state.

Stop dev with `rer dev --stop` before verification. Run `rer verify` for the
declared plan. To prepare Chromium for a standalone browser journey after
dependency installation, run `pnpm exec playwright install chromium`. This
uses the checkout's Playwright pin. [VERIFY-WORKFLOW.md](VERIFY-WORKFLOW.md)
lists the verification shards.

## Carry an adaptation forward

Keep source and branding in your fork. Store backups, the operator roster
and private configuration separately. The
[restore guide](docs/backup-and-restore.md) covers reenrolling operators and
reviewing workflow authority. The [upgrade guide](docs/upgrades.md) covers
reviewing a merge and replaying forward migrations against restored data.
