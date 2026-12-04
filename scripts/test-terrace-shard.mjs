import { spawnSync } from 'node:child_process';

const prefixes = {
 setup: [
  'Company setup opens ',
  'REPORT-007 and AGENT-002:',
  'AGENT-007:',
  'MOVE-002:',
  'LEASE-001:',
  'OPS-004:',
  'PORTAL-005: approved repair communication',
  'WORK-003: separate vendor requests',
  'PAY-003 and SAFE-006:',
  'PORT-006: sourced handover checklist',
  'WORK-006:',
  'OPS-003:',
  'REPORT-005:',
 ],
 // Keep the ordered tests that share the installation in this process.
 lifecycle: [
  'OPS-001:',
  'ROLE-001:',
  'rent charges, external receipts and corrections',
  'PORT-005: signed lease versions',
  'photographed inspection, WORK-004',
  'concurrent maintenance approvals',
  'MOVE-003:',
  'MOVE-009:',
  'complete backup restores into a fresh owner installation',
  'SAFE-004:',
  'a renewal waiting on the home',
  'BOUND-004:',
  'PORT-001:',
  'REPORT-002 and AGENT-009:',
  'ROLE-002:',
 ],
};

const [shard] = process.argv.slice(2);
const remaining = shard === 'operations';
if (!remaining && !Object.hasOwn(prefixes, shard)) {
 throw Error('Usage: test-terrace-shard.mjs setup|lifecycle|operations');
}

// The remaining shard also picks up any new test outside the named groups.
const selected = remaining ? Object.values(prefixes).flat() : prefixes[shard];
const pattern = `^(?:${selected.map(prefix => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
const filter = remaining ? '--test-skip-pattern' : '--test-name-pattern';
const result = spawnSync(process.execPath, [
 '--test', '--test-concurrency=1', `${filter}=${pattern}`, 'tests/terrace.test.mjs',
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
