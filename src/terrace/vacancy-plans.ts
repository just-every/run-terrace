// AGENT-002: freeze the reviewed plan and reforecast from the make-ready board on reads.
import { all, commit, guard, id, insist, one, sha256, sql, tenancy, text, type Context, type Row } from './core'
import { calculateScenarioPlan, scenarioReport } from './scenarios'
import { scenarioSourceGuard, scenarioSources } from './scenario-sources'

function taskBasis(board: Row) {
 return board.tasks.map((task: Row) => ({
  id: task.id, title: task.title, assignee: task.assignee, quoteCents: task.quote_cents,
  start: task.start, end: task.end, delayDays: task.delay_days,
 }))
}

function openBoardGuard(c: Context, board: Row) {
 return [
  guard(c, "EXISTS(SELECT 1 FROM tt_turnovers WHERE id=? AND state='open')", board.id),
  ...board.tasks.map((task: Row) => guard(c, 'EXISTS(SELECT 1 FROM tt_turnover_tasks WHERE id=? AND version=?)', task.id, task.version)),
 ]
}

function snapshotOf(report: Row, board: Row, key: string) {
 return {
  from: report.from, to: report.to, currency: report.currency, cadence: report.facts.tenancy.cadence,
  assumptions: report.assumptions, plan: report.plans.find((plan: Row) => plan.key === key),
  tenancy: report.facts.tenancy, propertyId: report.facts.property.id,
  agreement: report.facts.agreement, reserveSchedule: report.facts.reserveSchedule,
  payables: report.facts.payables, tasks: taskBasis(board),
 }
}

const revisionOf = (snapshot: ReturnType<typeof snapshotOf>) =>
 sha256(new TextEncoder().encode(JSON.stringify(snapshot)))

export async function vacancyComparison(c: Context, query: Row, board: Row) {
 const report = await scenarioReport(c, query, { move_out: board.move_out, vacancyDays: board.vacancyDays })
 const [repair, market] = await Promise.all(['repair', 'market'].map(key => revisionOf(snapshotOf(report, board, key))))
 return { ...report, planRevisions: { repair, market } }
}

function leaseGuard(c: Context, board: Row, t: Row) {
 return guard(c, `EXISTS(SELECT 1 FROM tt_tenancies WHERE id=? AND version=? AND unit_id=?
  AND COALESCE(ended_on,end_date)=? AND erased_at IS NULL AND custody_retired_at IS NULL)`,
  t.id, t.version, board.unit_id, board.move_out)
}

async function draftNeedsReview(c: Context, baseline: Row, board: Row, tenancyVersion: number) {
 if (baseline.tenancy?.version !== tenancyVersion || JSON.stringify(baseline.tasks) !== JSON.stringify(taskBasis(board))) return true
 const sources = await scenarioSources(c, baseline.propertyId, baseline.from, baseline.to)
 return sources?.agreements !== JSON.stringify(baseline.reserveSchedule) || sources?.payables !== JSON.stringify(baseline.payables)
}

export async function vacancyPlanCommand(c: Context, command: string, p: Row, board: Row): Promise<Row> {
 insist(board.state === 'open', 'board_published', 'This board is published.', 409)
 const saved = await one(c, 'SELECT * FROM tt_vacancy_plans WHERE turnover_id=?', board.id)
 insist(!saved?.approved_at, 'plan_approved', 'This board already has an approved baseline.', 409)
 if (command === 'turnover.plan.approve') {
  insist(saved?.id === text(p.planId, 'Saved plan', 100), 'plan_changed', 'Reload the board and review the saved plan again.', 409)
  const lease = await vacancyTenancy(c, saved.tenancy_id, board)
  const baseline = JSON.parse(saved.snapshot)
  insist(!await draftNeedsReview(c, baseline, board, lease.version), 'plan_changed', 'The plan sources changed. Compare and save a new draft before approving.', 409)
  await commit(c, [
   ...openBoardGuard(c, board),
   leaseGuard(c, board, baseline.tenancy),
   scenarioSourceGuard(c, baseline),
   guard(c, 'EXISTS(SELECT 1 FROM tt_vacancy_plans WHERE id=? AND approved_at IS NULL)', saved.id),
   sql(c, 'UPDATE tt_vacancy_plans SET approved_by=?,approved_at=? WHERE id=?', c.actor.id, c.now, saved.id),
  ], command, saved.id)
  return { id: saved.id, turnoverId: board.id, notice: 'Vacancy plan approved. The baseline is saved alongside the current forecast.' }
 }

 const lease = await vacancyTenancy(c, p.tenancyId, board)
 insist(p.plan === 'repair' || p.plan === 'market', 'invalid_plan', 'Choose repair-first or early listing.')
 const report = await scenarioReport(c, { ...p, tenancyId: lease.id }, { move_out: board.move_out, vacancyDays: board.vacancyDays })
 const snapshot = snapshotOf(report, board, p.plan)
 insist(p.reviewRevision === await revisionOf(snapshot), 'plan_changed', 'Compare again before saving this plan. Its reviewed inputs or sources changed.', 409)
 const key = id()
 await commit(c, [
  ...openBoardGuard(c, board),
  leaseGuard(c, board, snapshot.tenancy),
  scenarioSourceGuard(c, snapshot),
  guard(c, "COALESCE((SELECT id FROM tt_vacancy_plans WHERE turnover_id=? AND approved_at IS NULL),'')=? AND NOT EXISTS(SELECT 1 FROM tt_vacancy_plans WHERE turnover_id=? AND approved_at IS NOT NULL)", board.id, saved?.id ?? '', board.id),
  sql(c, `INSERT INTO tt_vacancy_plans(turnover_id,tenancy_id,id,snapshot,saved_by,saved_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(turnover_id) DO UPDATE SET tenancy_id=excluded.tenancy_id,id=excluded.id,snapshot=excluded.snapshot,saved_by=excluded.saved_by,saved_at=excluded.saved_at`,
   board.id, lease.id, key, JSON.stringify(snapshot), c.actor.id, c.now),
 ], command, key)
 return { id: key, turnoverId: board.id, notice: 'Vacancy plan saved. Review it on the make-ready board before approving.' }
}

export async function vacancyTenancy(c: Context, tenancyId: unknown, board: Row) {
 const lease = await tenancy(c, tenancyId)
 insist(lease.unit_id === board.unit_id && (lease.ended_on ?? lease.end_date) === board.move_out && !lease.custody_retired_at,
  'not_found', 'This tenancy is not the source of the make-ready board.', 404)
 return lease
}

export async function vacancyPlanRows(c: Context) {
 return all(c, `SELECT p.*, CASE WHEN t.erased_at IS NULL AND t.custody_retired_at IS NULL
  AND t.unit_id=b.unit_id AND COALESCE(t.ended_on,t.end_date)=b.move_out THEN t.version END AS tenancy_version
  FROM tt_vacancy_plans p JOIN tt_tenancies t ON t.id=p.tenancy_id JOIN tt_turnovers b ON b.id=p.turnover_id`)
}

export async function vacancyPlanForecast(c: Context, row: Row, board: Row) {
 const baseline = JSON.parse(row.snapshot)
 const workReadyDate = board.available_on ?? board.readyDate
 const makeReadyDays = (Date.parse(workReadyDate) - Date.parse(baseline.from)) / 86400000
 const approved = !!row.approved_at
 const approvedPlan = baseline.plan
 const current = makeReadyDays === approvedPlan.makeReadyDays ? approvedPlan
  : calculateScenarioPlan({ ...approvedPlan, makeReadyDays }, baseline.from, baseline.to,
    baseline.cadence, approvedPlan.payableCents, approvedPlan.reserveRequirementCents, approvedPlan.rentBasis)
 const previousTasks = new Map<string, Row>(baseline.tasks.map((task: Row) => [task.id, task]))
 const tasks = board.tasks.filter((task: Row) => task.state !== 'checked' && task.start > previousTasks.get(task.id)?.start)
  .sort((a: Row, b: Row) => a.start.localeCompare(b.start) || a.position - b.position)
 const laterEnds = new Set(board.tasks.filter((task: Row) => task.end > previousTasks.get(task.id)?.end).map((task: Row) => task.id))
 const nextTask = tasks.find((task: Row) => JSON.parse(task.depends_on).some((dep: string) => laterEnds.has(dep))) ?? tasks[0]
 return {
  id: row.id, tenancyId: row.tenancy_id, savedBy: row.saved_by, savedAt: row.saved_at,
  approvedBy: row.approved_by, approvedAt: row.approved_at, baseline, current,
  needsReview: !approved && await draftNeedsReview(c, baseline, board, row.tenancy_version),
  nextTask: approved && nextTask ? { id: nextTask.id, title: nextTask.title, previousStart: previousTasks.get(nextTask.id)?.start, start: nextTask.start } : null,
 }
}
