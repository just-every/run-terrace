import branding from '../branding.json'
import { escape as e, money, type Row } from './core'
import { CSV_HEADERS, IMPORT_KIT, LEASE_TYPE_HEADER, OPTIONAL_HEADERS, RESIDENTIAL_ONLY } from './imports-source'
import { APPFOLIO_KIT, APPFOLIO_VERSION } from './imports-appfolio'
import { migrationView } from './migration-view'
import { BUILDIUM_VERSION } from './imports-buildium'
import { buildiumIntake } from './imports-buildium-view'

const hidden = (name: string, value: unknown) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`
function form(command: string, body: string, payload: Row = {}, upload = false) {
  return `<form method="post" action="/app/command"${upload ? ' enctype="multipart/form-data"' : ''}>${hidden('command',command)}${hidden('tab','import')}${Object.entries(payload).map(([key,value])=>hidden(key,value)).join('')}${body}</form>`
}

function review(data: Row) {
  if (!data.fingerprint || !data.counts) return ''
  const counts = data.counts
  const buildium = data.format === BUILDIUM_VERSION
  const appfolio = data.format === APPFOLIO_VERSION
  const incumbent = buildium || appfolio
  const options = incumbent ? { format: data.format, ownerName: data.ownerName, ownerEmail: data.ownerEmail, residential: data.residential, ...(appfolio ? { recordedAt: data.recordedAt } : {}) } : {}
  const rows: Row[] = data.rows ?? []
  const table = `<div class="table-scroll"><table><thead><tr><th>${incumbent ? 'CSV record' : 'Source ref'}</th><th>Property</th><th>Tenant</th><th>Lease</th><th>Rent</th><th>Time zone</th><th>Review</th></tr></thead><tbody>${rows.map(row => `<tr><td>${e(incumbent ? row.sourceRow : row.ref)}</td><td>${e(row.value?.address)}${row.value?.unit_id ? '<br>Matched Terrace unit' : ''}</td><td>${e(row.value?.tenant_name)}<br>${e(row.value?.tenant_email)}</td><td>${e(row.value?.start_date)} — ${e(row.value?.end_date)}</td><td>${row.value ? `${e(money(row.value.rent_cents, row.value.currency))} ${e(row.value.currency)} ${e(row.value.cadence)}` : ''}</td><td>${e(row.value?.time_zone)}</td><td>${e(row.rejection ?? row.review ?? 'Ready')}</td></tr>`).join('')}</tbody></table></div>`
  const diagnostics: Row[] = data.diagnostics ?? []
  const errors = diagnostics.some(d=>d.severity === 'error') || counts.rejected > 0
  const approval = errors ? '<p>Correct rejected records and preview again before importing.</p>' : form('import.apply', '<p>Approval creates the new tenancies shown above. The source and journal remain available after undo.</p><button type="submit">Approve and import these tenancies</button>', { namespace: data.namespace, csvBase64: data.csvBase64, fingerprint: data.fingerprint, ...options })
  return `<article class="card"><h3>Review before importing</h3><p>${e(counts.input)} source records · ${e(counts.effects)} tenancies · ${e(counts.rejected)} rejected${buildium ? ` · ${e(counts.duplicates)} duplicate${counts.duplicates === 1 ? '' : 's'}` : ''}</p>${incumbent ? `<p>Property owner <strong>${e(data.ownerName)}</strong> (${e(data.ownerEmail)})</p>` : ''}<p>Source namespace: <strong>${e(data.namespace)}</strong></p><p>Reviewed fingerprint: <code>${e(data.fingerprint)}</code></p>${diagnostics.length ? `<ul>${diagnostics.map(d=>`<li>${incumbent && d.location?.row ? `CSV record ${e(d.location.row)} · ` : ''}${e(d.severity)}: ${e(d.message)}</li>`).join('')}</ul>` : ''}${table}${approval}</article>`
}

function journal(data: Row) {
  if (!data.job) return ''
  const job = data.job
  const originals: Row[] = data.originals ?? []
  const batches: Row[] = data.journal ?? []
  return `<article class="card"><h3>Import ${e(job.id)}</h3><p>${e(data.outcome ?? job.outcome ?? job.state)} · ${e(job.checkpoint)} / ${e(job.total)} source records</p><p>Fingerprint: <code>${e(job.fingerprint)}</code></p>${['queued','applying'].includes(job.state) ? form('import.apply','<button type="submit">Continue approved import</button>',{jobId:job.id,fingerprint:job.fingerprint}) : ''}${job.error ? `<p>${e(job.error)}</p>` : ''}${originals.length ? `<h4>Original source</h4><ul>${originals.map(original=>`<li>${e(original.name)} · ${e(original.size)} bytes · SHA-256 <code>${e(original.sha256)}</code>${original.original?.status === 'retained' ? ` · <a download="${e(original.name)}" href="data:text/csv;base64,${e(original.original.base64)}">Download exact original</a>` : ` · ${e(original.original?.reason)}`}</li>`).join('')}</ul>` : ''}${batches.length ? `<h4>Durable journal</h4><ul>${batches.map(batch=>`<li>${e(batch.action)} · source ${e(batch.position)}–${e(batch.end_position)} · fence ${e(batch.fence)}</li>`).join('')}</ul>` : ''}</article>`
}

function appfolioIntake(data: Row) {
  const draft = data.format === APPFOLIO_VERSION ? data : {}
  return `<h3>${APPFOLIO_KIT}</h3>${form('import.preview', `
    <p>Export an ungrouped Tenant Directory from AppFolio for one property owner at a time. Include Unit for multi-unit properties. Exact property address and unit identifiers match existing Terrace units. Review unmatched addresses before importing.</p>
    <label>AppFolio CSV file<input name="csvFile" type="file" accept=".csv,text/csv" required></label>
    <label>AppFolio source namespace<input name="namespace" value="${e(draft.namespace ?? '')}" maxlength="100" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]*" required></label>
    <label>Property owner name<input name="ownerName" value="${e(draft.ownerName ?? '')}" maxlength="200" required></label>
    <label>Property owner email<input name="ownerEmail" type="email" value="${e(draft.ownerEmail ?? '')}" maxlength="254" required></label>
    <label><input name="residential" type="checkbox" value="yes"${draft.residential === 'yes' ? ' checked' : ''} required> This report contains only residential USD monthly leases for this owner, with one primary resident per lease.</label>
    <button type="submit">Preview AppFolio import</button>`, { format: APPFOLIO_VERSION }, true)}`
}

export function importView(data: any): string {
  const jobs: Row[] = data.jobs ?? [], erasures: Row[] = data.erasureJournal ?? []
  const nativeDraft = [APPFOLIO_VERSION, BUILDIUM_VERSION].includes(data.format) ? {} : data
  const intake = form('import.preview', `<label>Source namespace<input name="namespace" value="${e(nativeDraft.namespace ?? 'terrace-tenancies-v1')}" maxlength="100" pattern="[A-Za-z0-9][A-Za-z0-9_.-]*" required></label><label>CSV source<textarea name="csv" rows="9" required maxlength="256000" placeholder="${e(CSV_HEADERS.join(','))}">${e(nativeDraft.csv ?? '')}</textarea></label><p>Up to 100 tenancies and 256,000 UTF-8 bytes. Keep one namespace for the same source system and stable references for each tenancy.</p><button type="submit">Preview import</button>`)
  return `<section aria-labelledby="move-in-heading"><h2 id="move-in-heading">Move into ${e(branding.name)}</h2><p>${e(IMPORT_KIT)} imports existing tenancy records. Preview the file, inspect its fingerprint and approve it as the installation owner.</p><p>${e(RESIDENTIAL_ONLY)} A row whose ${e(LEASE_TYPE_HEADER)} is not residential is held as an exception and never imported as a tenancy.</p><details><summary>CSV columns</summary><p><code>${e(CSV_HEADERS.join(','))}</code></p><p>Dates use YYYY-MM-DD. Rent is a positive decimal with at most two decimal places, in the row's currency. Optional ${e(OPTIONAL_HEADERS.slice(1).join(' and '))}: currency is USD (when empty) or AUD for a historical AUD tenancy, which stays AUD and is never converted; time_zone is the property's IANA zone, for example America/Chicago (when empty, the office zone). Cadence is weekly, fortnightly (every two weeks) or monthly. created_at is the source record's ISO UTC creation timestamp, for example 2025-01-01T00:00:00.000Z. Optional ${e(LEASE_TYPE_HEADER)} is empty or residential; any other value is held as an exception. CSV quotes and escaped quotes are supported.</p></details>${migrationView(data)}<h3>Tenancy CSV</h3>${intake}${appfolioIntake(data)}${buildiumIntake(data)}${review(data)}${journal(data)}<h3>Import history</h3>${jobs.length ? jobs.map(job=>`<article class="card"><h4>${e(job.namespace)}</h4>${job.mappingVersion === APPFOLIO_VERSION ? `<p>${APPFOLIO_KIT}</p>` : ''}<p>${e(job.outcome ?? job.state)} · ${e(job.checkpoint)} / ${e(job.total)} source records</p><p><code>${e(job.fingerprint)}</code></p>${form('import.journal','<button type="submit">Inspect journal and original</button>',{jobId:job.id})}${['queued','applying'].includes(job.state) ? form('import.apply','<button type="submit">Continue approved import</button>',{jobId:job.id,fingerprint:job.fingerprint}) : ''}${!['undone','rolled_back'].includes(job.state) ? form('import.undo','<p>Undo removes unchanged imported tenancies. Later edits or added ledger, inspection or maintenance work are preserved and stop undo.</p><button class="danger" type="submit">Undo import</button>',{jobId:job.id}) : ''}</article>`).join('') : '<p>No imports yet.</p>'}${erasures.length ? `<h3>Import erasure receipts</h3><ul>${erasures.map(row=>`<li>${e(row.recordedAt)} · receipt <code>${e(row.receiptId)}</code> · ${e(row.recordsErased)} records erased · ${e(row.jobsRetired)} jobs retired</li>`).join('')}</ul>` : ''}</section>`
}
