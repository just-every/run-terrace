// WORK-013 on the Properties page: a unit's make-ready board with planned dates, blockers, checks and publishing.
import { escape as e, money, type Row } from './core'
import { usDate } from './format'

const hidden = (name: string, value: unknown) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`
const form = (command: string, body: string) => `<form method="post" action="/app/command">${hidden('command', command)}${hidden('tab', 'properties')}${body}</form>`

function taskRow(t: Row, manage: boolean, open: boolean) {
 const actions = !open ? '' : `${t.state === 'open' ? form('turnover.task.submit', hidden('taskId', t.id) + '<button class="secondary" type="submit">Submit done</button>') : ''}${manage && t.state === 'submitted' ? form('turnover.task.check', hidden('taskId', t.id) + `<button type="submit"${t.blockedBy.length ? ' disabled' : ''}>Check completion</button>`) : ''}${manage && t.state !== 'checked' ? `<details><summary>Edit task</summary>${form('turnover.task.update', hidden('taskId', t.id) + `<label>Assignee<input name="assignee" value="${e(t.assignee)}"></label><label>Duration (days)<input name="durationDays" type="number" min="1" max="60" value="${t.duration_days}"></label><label>Delay (days)<input name="delayDays" type="number" min="0" max="120" value="${t.delay_days}"></label><label>Quote (USD)<input name="quote" type="number" min="0.01" step="0.01" value="${t.quote_cents ? (t.quote_cents / 100).toFixed(2) : ''}"></label><button type="submit">Save task</button>`)}</details>` : ''}`
 return `<li>${e(t.title)} · ${e(t.assignee)} · ${usDate(t.start)} to ${usDate(t.end)}${t.delay_days ? ` (delayed ${t.delay_days} ${t.delay_days === 1 ? 'day' : 'days'})` : ''}${t.quote_cents ? ` · quote ${money(t.quote_cents, 'USD')}` : ''} · ${t.state}${t.blockedBy.length && t.state !== 'checked' ? ' · <strong>blocked by an unchecked earlier task</strong>' : ''}${actions}</li>`
}

function vacancyPlanView(board: Row, approve: boolean) {
 const saved = board.vacancyPlan
 const link = board.state === 'open' && board.vacancy_tenancy_id && !saved?.approvedAt
  ? `<p><a href="/app?tab=tenancy&amp;tenancy=${e(board.vacancy_tenancy_id)}&amp;turnoverId=${e(board.id)}#cash-scenario">Compare vacancy plans</a></p>` : ''
 if (!saved) return link
 const { baseline, current } = saved
 const amount = (n: number) => e(money(n, baseline.currency))
 const displayDay = (date: unknown) => e(usDate(date))
 const metrics = (title: string, item: Row) => `<div><h6>${title}</h6><dl>
  <dt>Work ready</dt><dd>${displayDay(item.workReadyDate)}</dd><dt>Marketing starts</dt><dd>${displayDay(item.marketingDate)}</dd>
  <dt>First rent</dt><dd>${displayDay(item.readyDate)}</dd><dt>Vacant days in horizon</dt><dd>${e(item.vacantDaysInHorizon)}</dd>
  <dt>Operating cash after distributions</dt><dd>${amount(item.afterDistributionsCents)}</dd></dl></div>`
 const approval = approve && board.state === 'open' && !saved.approvedAt && !saved.needsReview
  ? form('turnover.plan.approve', hidden('turnoverId', board.id) + hidden('planId', saved.id) + '<button type="submit">Approve vacancy plan</button>') : ''
 const next = saved.nextTask
 const plan = baseline.plan
 return `<div class="vacancy-plan"><h5>${e(plan.name)}</h5>
 <p>${saved.approvedAt ? 'Approved ' + displayDay(saved.approvedAt.slice(0, 10)) : 'Saved draft'} · Forecast through ${displayDay(baseline.to)}</p>
 <div class="form-columns">${metrics(saved.approvedAt ? 'Approved baseline' : 'Saved forecast', plan)}${metrics('Current forecast', current)}</div>
 ${next ? `<p><strong>Next task affected:</strong> ${e(next.title)} moved from ${displayDay(next.previousStart)} to ${displayDay(next.start)}.</p>` : ''}
 ${saved.needsReview ? '<p>The plan sources changed. Compare again and save a new draft before approving.</p>' : ''}
 <details><summary>Saved assumptions and sources</summary>
 <p>${displayDay(baseline.assumptions.date)} · ${e(baseline.assumptions.reference)} · ${e(baseline.assumptions.confidence)}</p><p>${e(plan.source)}</p>
 <p>Letting estimate ${e(plan.vacancyDays)} days. Rent ${amount(plan.rentCents)} per ${e(baseline.cadence)} at ${plan.collectionBp / 100}% collection.
 ${plan.renewalDate ? `Renewal rent ${amount(plan.renewalRentCents)} from ${displayDay(plan.renewalDate)}. ${e(plan.renewalBasis)}. ` : ''}
 Concession ${amount(plan.concessionCents)}. Opening cash ${amount(plan.openingCashCents)}. Capital ${amount(plan.capitalCents)}. Distributions ${amount(plan.distributionsCents)}.</p>
 <p>Deposits already held ${amount(plan.depositsHeldCents)}. New deposits ${amount(plan.newDepositsCents)}. Refunds ${amount(plan.depositRefundsCents)}.</p>
 <p>Payables ${amount(plan.payableCents)}. Reserve ${amount(plan.reserveRequirementCents)} from ${e(baseline.agreement.reference)}.</p>
 ${baseline.payables.length ? `<ul>${baseline.payables.map((bill: Row) => `<li>Invoice ${e(bill.invoice)} · revision ${e(bill.version)} · ${amount(bill.amountCents)}</li>`).join('')}</ul>` : ''}
 <ul>${baseline.tasks.map((task: Row) => `<li>${e(task.title)} · ${e(task.assignee)} · ${displayDay(task.start)} to ${displayDay(task.end)}${task.quoteCents ? ' · quote ' + amount(task.quoteCents) : ''}</li>`).join('')}</ul></details>
 ${approval}${link}</div>`
}

export function turnoverSection(u: Row, boards: Row[], manage: boolean, lastMoveOut: string | null | undefined, vacancy: { read: boolean; approve: boolean }) {
 const mine = boards.filter(b => b.unit_id === u.id), open = mine.find(b => b.state === 'open')
 const board = (b: Row) => `<div class="board" id="turnover-${e(b.id)}"><h5>Make-ready from move-out ${usDate(b.move_out)}</h5><p>${b.state === 'ready' ? `Ready: available from ${usDate(b.available_on)}` : `Planned ready ${usDate(b.readyDate)} · ${b.vacancyDays} vacant ${b.vacancyDays === 1 ? 'day' : 'days'} after move-out`}</p><ul>${b.tasks.map((t: Row) => taskRow(t, manage, b.state === 'open')).join('')}</ul>${vacancy.read ? vacancyPlanView(b, vacancy.approve) : ''}${manage && b.state === 'open' ? form('turnover.publish', hidden('turnoverId', b.id) + `<button type="submit"${b.tasks.every((t: Row) => t.state === 'checked') ? '' : ' disabled'}>Publish available date</button>`) : ''}</div>`
 const start = manage && !open && lastMoveOut !== undefined ? form('turnover.open', hidden('unitId', u.id) + `<label>${lastMoveOut === null ? 'Check-out date' : 'Move-out date'}<input name="moveOut" type="date" required value="${e(lastMoveOut)}"></label><button class="secondary" type="submit">Open make-ready board</button>`) : ''
 return mine.map(board).join('') + start
}
