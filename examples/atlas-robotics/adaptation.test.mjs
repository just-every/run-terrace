import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { installation, tenancyInput } from '../../tests/api/harness.mjs'

const readRecipe = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'))
const reportSpec = await readRecipe('commissioning-report.json')
const workflowTemplate = await readRecipe('renewal-template.json')
const source = 'Seattle housing roster FAC-12'
const readJson = async (app, path) => {
  const response = await app.request(path)
  assert.equal(response.status, 200)
  return response.json()
}

test('Atlas housing allocation and renewal workflow survive an independent restore', async t => {
  const today = '2026-11-01'
  const now = today + 'T20:00:00.000Z'
  const app = await installation({ now })
  t.after(() => app.close())

  const portfolio = await app.command('portfolio.add', { name: 'US Field Housing' })
  const property = await app.command('property.add', {
    portfolioId: portfolio.id, name: 'Seattle Field Housing', kind: 'multifamily',
    address: '100 Example Avenue, Seattle, WA', timeZone: 'America/Los_Angeles',
  })
  const addUnit = identifier => app.command('unit.add', {
    propertyId: property.id, identifier, bedrooms: 1, bathrooms: 1,
  })
  const commissioning = await addUnit('A1')
  const support = await addUnit('A2')
  const scope = { portfolioId: portfolio.id, entity: 'unit', readRoles: ['portfolio_manager'] }
  const field = await app.command('custom.field.define', {
    ...scope, key: 'housing_allocation', label: 'Housing allocation', type: 'select',
    options: ['Commissioning', 'Field support', 'Visitor'], reason: 'Facilities roster FAC-12',
  })
  for (const [unit, value] of [[commissioning, 'Commissioning'], [support, 'Field support']]) {
    await app.command('custom.value.set', { fieldId: field.id, entityId: unit.id, value, version: 0, source })
  }
  const catalog = await readJson(app, '/api/custom-reports')
  const recorded = catalog.fields.find(item => item.id === field.id).values
  assert.deepEqual(recorded.map(item => JSON.parse(item.value)).sort(), ['Commissioning', 'Field support'])

  const report = await app.command('custom.report.save', {
    ...scope, name: 'Commissioning housing', spec: reportSpec, reason: 'Find commissioning allocations',
  })
  const reportPath = '/api/custom-report?id=' + report.id
  const result = await readJson(app, reportPath)
  assert.deepEqual(result.rows.map(row => [row.entityId, row.cells.allocation]), [[commissioning.id, 'Commissioning']])
  const csvResponse = await app.request(reportPath + '&format=csv')
  assert.equal(csvResponse.status, 200)
  const csv = await csvResponse.text()
  assert.match(csv, /Seattle Field Housing.*A1.*Commissioning.*Seattle housing roster FAC-12/)
  assert.doesNotMatch(csv, /Field support|A2/)

  const lease = async (unit, endDate, tenantName) => app.command('tenancy.create', {
    ...tenancyInput, address: 'Seattle Field Housing', unitId: unit.id, startDate: '2026-01-01',
    endDate, tenantName, tenantEmail: tenantName.toLowerCase() + '@example.test',
  })
  const due = await lease(commissioning, '2026-12-16', 'Casey')
  await lease(support, '2027-01-15', 'Morgan')
  const owner = (await readJson(app, '/auth/session')).operator.id
  const templateInputs = { ...workflowTemplate, propertyId: property.id }
  const template = await app.command('workflow.template', { ...templateInputs, escalateTo: owner })
  const workflowPath = '/api/workflows'
  const matches = async target => (await readJson(target, workflowPath)).ready.find(item => item.templateKey === template.templateKey).subjects
  assert.deepEqual(await matches(app), [], 'The rule needs a renewal record even when a lease is within 60 days')
  await app.command('renewal.schedule', { from: today, to: '2027-01-15', propertyId: property.id })
  const renewal = (await app.state(due.id)).renewals[0]
  assert.deepEqual((await matches(app)).map(item => item.id), [renewal.id])

  const sweep = await app.command('workflow.sweep')
  assert.equal(sweep.started.length, 1)
  assert.equal(app.messages.length, 0)
  const run = (await readJson(app, workflowPath)).runs[0]
  assert.deepEqual([run.subject_id, run.step_due_on, run.step.title], [renewal.id, '2026-11-06', workflowTemplate.steps[0].title])
  await app.command('workflow.step', { runId: run.id, version: run.version, reference: 'Facilities rotation review FAC-12' })
  const next = (await readJson(app, workflowPath)).runs[0]
  assert.equal(next.step.title, workflowTemplate.steps[1].title)

  const readable = await app.request('/api/readable-export')
  assert.equal(readable.status, 200)
  const zip = Buffer.from(await readable.arrayBuffer())
  // Terrace's readable ZIP stores text and its entry names uncompressed.
  for (const evidence of ['tables/tt_custom_values.csv', source, 'tables/tt_workflow_templates.csv',
    workflowTemplate.name, 'templates and run evidence retain the original operator IDs']) {
    assert.ok(zip.includes(evidence), 'Readable export includes ' + evidence)
  }

  const backup = await app.request('/api/backup')
  assert.equal(backup.status, 200)
  const restored = await installation({ now })
  t.after(() => restored.close())
  await restored.formCommand('data.restore', { confirm: 'RESTORE', backup: new File([await backup.arrayBuffer()], 'atlas-robotics.rer') })
  assert.deepEqual((await readJson(restored, reportPath)).rows, result.rows)
  const restoredCsv = await restored.request(reportPath + '&format=csv')
  assert.equal(await restoredCsv.text(), csv)

  const destinationOwner = (await readJson(restored, '/auth/session')).operator.id
  assert.notEqual(destinationOwner, owner)
  const restoredWorkflow = await readJson(restored, workflowPath)
  assert.equal(restoredWorkflow.runs[0].next_action, next.next_action)
  assert.equal(restoredWorkflow.templates[0].sweep_configurer_eligible, false)
  const workflowPage = await restored.request('/app?tab=workflows')
  const html = await workflowPage.text()
  assert.equal(workflowPage.status, 200)
  assert.match(html, /The sweep skips this template/)
  assert.match(html, /name="escalateTo" required><option value="">Choose a current escalation contact/)

  await restored.command('workflow.sweep')
  const escalated = (await readJson(restored, workflowPath)).runs[0]
  assert.deepEqual([escalated.state, escalated.escalated_to], ['escalated', destinationOwner])
  await restored.command('workflow.template', {
    ...templateInputs, templateKey: template.templateKey, version: template.version, escalateTo: destinationOwner,
  })
  const rebound = (await readJson(restored, workflowPath)).templates[0]
  assert.deepEqual([rebound.version, rebound.sweep_configurer_eligible], [2, true])
  assert.equal(restored.messages.length, 0)
})
