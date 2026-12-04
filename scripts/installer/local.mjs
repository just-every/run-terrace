import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { operatorInstaller, developmentTarget, previewTarget } from '@runeditrun/rer/operator-installer';
import { selectLocalState } from '@runeditrun/rer/local/state';
import { commandAdapter as createCommandAdapter } from '@runeditrun/rer/adapter';
import { ownerDeploy } from '@runeditrun/rer/deploy';
import { localPortability } from '@runeditrun/rer/portability';
import * as model from './ui/seed.mjs';
import { discloseProviderCosts } from './provider-costs.mjs';

export { selectLocalState };
const lifecycle = operatorInstaller({
 database: 'foundation', features: model.features,
 async prepare({ root, input, store }) {
  // export and import run prepare without answers; the saved branding stays.
  if (input.APP_NAME === undefined && input.PRIMARY_COLOR === undefined) return;
  const file = join(root, 'src/branding.json');
  const branding = JSON.parse(await readFile(file, 'utf8'));
  const name = input.APP_NAME ?? branding.name;
  const primaryColor = input.PRIMARY_COLOR ?? branding.primaryColor;
  if (name === branding.name && primaryColor === branding.primaryColor) return;
  await store.step('Saving application branding');
  await writeFile(file, JSON.stringify({ ...branding, name, primaryColor }, null, 2) + '\n');
 },
});
export const adapter = lifecycle;
export const { install } = lifecycle;
export const commandAdapter = createCommandAdapter(lifecycle, {
 dev: developmentTarget, preview: previewTarget, verify: ['pnpm', ['run', 'verify:app']], deploy: discloseProviderCosts(ownerDeploy('deploy.json', lifecycle)),
 portability: localPortability({ database: 'foundation', policyModule: 'src/terrace/archive-policy.mjs', transient: ['local runtime caches and logs'] }),
 mailOffSignIn: 'rer signin',
 site: { entry: 'src/site/pages.ts', output: 'dist/site', declaration: 'deploy-site.json' },
 setup: { manifestFile: 'rer-setup.json' }, browserModule: 'scripts/installer/ui/seed.mjs',
 // Local dev identity: the local-only Worker entry, the build output rer build
 // scans for the dev layer, and the kept end-to-end email-link test.
 devIdentity: { entry: 'src/server.dev.ts', output: ['dist'], emailLinkTest: 'tests/email-link.mjs' },
 localOnlyKeys: ['RER_DEV_ORIGIN', 'RER_DEV_IDENTITY'],
 product: model.product.name, input: { names: { email: 'OWNER_EMAIL', name: 'displayName' }, async defaults(root) { const branding = JSON.parse(await readFile(join(root, 'src/branding.json'), 'utf8')); return { APP_NAME: branding.name, PRIMARY_COLOR: branding.primaryColor }; } },
});
