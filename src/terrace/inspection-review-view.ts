import { escape as e, type Row } from './core'
import { form, hidden } from './view'
import { compareFindings, currentPair, observations, type Comparison, type InspectionReview } from './inspection-review'

const location = (item: Row) => e(item.room) + ' · ' + e(item.asset)
const findingLabel = (row: Comparison) => row.mismatch
  ? `Entry · ${location(row.before!)} / Exit · ${location(row.after!)}`
  : location(row.after ?? row.before!)
const fieldUrl = (t: Row) => '/app?tab=field&amp;tenancy=' + e(t.id)
const needsVisit = (row: Comparison, status: string | undefined = row.observation?.status) =>
  !!row.gap || status === 'visit' || status === 'conflict'
  || row.before?.condition === 'unknown' || row.after?.condition === 'unknown'

function pair(data: Row, inspection: Row, exit: Row, entry?: Row) {
  const review = (data.inspectionReviews as InspectionReview[]).find(r =>
    r.capture_id === exit.id && r.entry_capture_id === (entry?.id ?? null))
  const entryInspection = data.inspections.find((r: Row) => r.id === entry?.inspection_id)
  const current = currentPair(inspection, exit, entryInspection, entry)
  return { exit, entry, review, current, rows: compareFindings(entry, exit, review) }
}
type Pair = ReturnType<typeof pair>
const lastCapture = (data: Row, id: string) => (data.captures as Row[]).filter(f => f.inspection_id === id).at(-1)
export const latestComparison = (data: Row, inspection: Row, exit: Row) =>
  pair(data, inspection, exit, lastCapture(data, inspection.entry_id))
const rowId = ({ exit, entry }: Pair, index: number) => `finding-${e(exit.id)}-${e(entry?.id ?? 'none')}-${index}`

function originals(item: Row, data: Row) {
  return item.media.map((m: Row) => {
    const source = data.inspectionMedia.find((v: Row) => v.id === m.id)
    const url = '/api/record-media/file?id=' + e(encodeURIComponent(m.id))
    const preview = m.media_type.startsWith('image/')
      ? `<img loading="lazy" alt="${location(item)} · ${e(m.name)}" src="${url}"><small>Full image scaled to fit. Use the filename to download the original.</small>`
      : m.media_type.startsWith('video/') ? `<video controls preload="none" src="${url}"></video>` : ''
    return `<div class="inspection-original">
      <small>Original · <time>${e(m.captured_at)}</time></small>
      <a href="${url}">${e(m.name)}</a>
      <details><summary>${preview ? 'View original' : 'Original details'}</summary>${preview}
        ${source ? `<small>Version ${e(source.version)} · ${e(source.source)}</small>` : ''}
        <small>SHA-256 <code>${e(m.sha256)}</code></small>
      </details>
    </div>`
  }).join('') || '<small>No original attached to this finding.</small>'
}

function finding(data: Row, capture: Row, item: Row) {
  const responses = (data.acknowledgements as Row[]).filter(r => r.capture_id === capture.id && r.item_key === item.key)
  return `<strong>${e(item.condition)}</strong><p class="preserve-lines">${e(item.notes)}</p>
    <small>Reading: ${e(item.reading)}</small>${originals(item, data)}
    ${responses.map(a => `<p><strong>Resident’s record · ${e(a.outcome)}</strong><br>${e(a.note)}<br>Source: ${e(a.source)}</p>`).join('')}`
}

function check(name: string, label: string, checked?: boolean) {
  return `<label class="include-note"><input type="checkbox" name="${e(name)}" value="yes"${checked ? ' checked' : ''}>${label}</label>`
}

function sourceCell(data: Row, row: Comparison, side: 'entry' | 'exit', capture: Row | undefined, edit: boolean) {
  const item = side === 'entry' ? row.before : row.after
  if (!item || !capture) return `No ${side} finding recorded`
  return (row.mismatch ? `<p><strong>${location(item)}</strong></p>` : '') + finding(data, capture, item)
    + (edit ? check(side + ':' + row.key, 'Include ' + side + ' note', row.observation?.include.includes(side)) : '')
}

function reviewCell(row: Comparison, edit: boolean) {
  const { key, gap, observation } = row
  const state = observation?.status ?? 'unreviewed'
  const options = Object.entries(observations)
    .filter(([value]) => !gap || (value !== 'difference' && value !== 'unchanged'))
    .map(([value, label]) => `<option value="${value}"${needsVisit(row, value) ? ' data-visit' : ''}${value === state ? ' selected' : ''}>${label}</option>`).join('')
  return `<span class="pill pending" data-visit-flag${needsVisit(row) ? '' : ' hidden'}>Needs a visit</span>
    ${edit ? `<label>Your review<select name="review:${e(key)}">${options}</select></label>
    <label>Observation or next check<textarea name="note:${e(key)}" maxlength="500" rows="2">${e(observation?.note)}</textarea></label>
    ${check('include:' + key, 'Include my observation', observation?.include.includes('note'))}`
    : `<p>${observations[state]}</p><p class="preserve-lines">${e(observation?.note)}</p>`}`
}

function draft(t: Row, comparison: Pair, earlier = false) {
  const { rows, entry, exit, review } = comparison
  const selected = rows.flatMap((row, index) => {
    const { observation, before, after } = row
    if (!observation?.include.length) return []
    const notes = observation.include.map(side => {
      const [label, note] = side === 'note' ? ['Observation', observation.note]
        : side === 'entry' ? ['Entry · ' + entry?.captured_at, before?.notes] : ['Exit · ' + exit.captured_at, after?.notes]
      return `<p class="preserve-lines"><strong>${e(label)}</strong> · ${e(note)}</p>`
    }).join('')
    return [`<li><a href="${fieldUrl(t)}#${rowId(comparison, index)}">${findingLabel(row)}</a>
      · ${observations[observation.status]}${needsVisit(row) && observation.status !== 'visit' ? ' · Needs a visit' : ''}
      ${row.gap ? `<small>${e(row.gap)}</small>` : ''}${notes}</li>`]
  })
  if (!selected.length) return ''
  return `<aside class="inspection-draft"><h4>${earlier ? 'Earlier checklist · read only' : 'Maintenance checklist draft'}</h4>
    <p>${entry ? 'Entry captured ' + e(entry.captured_at) + ' · ' : ''}Exit captured ${e(exit.captured_at)} · Revision ${review?.revision} · ${selected.length} ${selected.length === 1 ? 'item' : 'items'}</p>
    <ol>${selected.join('')}</ol><small>For review only. Open an item to check its sources. No work has been created.</small></aside>`
}

export function maintenanceChecklists(t: Row, data: Row) {
  if (!data.inspectionReviews?.length) return ''
  return (data.inspections as Row[]).filter(i => i.kind === 'move_out').map(i => {
    const exit = lastCapture(data, i.id)
    if (!exit) return ''
    const comparison = latestComparison(data, i, exit)
    return comparison.current ? draft(t, comparison) : ''
  }).join('')
}

function comparisonTable(data: Row, comparison: Pair, edit: boolean) {
  const { entry, exit, rows } = comparison
  const visits = rows.filter(row => needsVisit(row)).length, gaps = rows.filter(row => row.gap).length
  const source = (label: string, capture?: Row) => {
    if (!capture) return '<p>No entry inspection selected</p>'
    const inspection = data.inspections.find((i: Row) => i.id === capture.inspection_id)
    return `<p><strong>${label} inspection · ${e(inspection.inspection_date)}</strong>
      <small>Checklist captured ${e(capture.captured_at)} · ${e(capture.source)}</small></p>`
  }
  return `<div class="inspection-sources">${source('Entry', entry)}${source('Exit', exit)}</div>
    <p>${rows.length} ${rows.length === 1 ? 'item' : 'items'} · ${rows.length - gaps} with paired views · ${gaps} without a comparison · <span data-visit-count aria-live="polite">${visits} needing a visit</span></p>
    <div class="table-scroll"><table class="inspection-comparison"><thead><tr>
      <th scope="col">Room / asset</th><th scope="col">Entry</th>
      <th scope="col">Exit</th><th scope="col">Review</th>
    </tr></thead><tbody>${rows.map((row, index) => {
      return `<tr id="${rowId(comparison, index)}">
        <th scope="row">${findingLabel(row)}<small>${e(row.key)}</small>
          <p>${e(row.gap || 'Paired views')}</p>
          ${!row.mismatch && row.before && row.after && row.before.notes !== row.after.notes ? '<small>Notes differ</small>' : ''}</th>
        <td data-label="Entry${entry ? ' · ' + e(entry.captured_at) : ''}">${sourceCell(data, row, 'entry', entry, edit)}</td>
        <td data-label="Exit · ${e(exit.captured_at)}">${sourceCell(data, row, 'exit', exit, edit)}</td>
        <td data-label="Review">${reviewCell(row, edit)}</td></tr>`
    }).join('')}</tbody></table></div>`
}

export function inspectionComparison(t: Row, data: Row, inspection: Row, current: Pair, manage: boolean) {
  const { exit: last, entry } = current
  const earlier = (data.inspectionReviews as InspectionReview[]).map(review => {
    const exit = data.captures.find((f: Row) => f.id === review.capture_id && f.inspection_id === inspection.id)
    if (!exit || (inspection.kind === 'move_out' && review === current.review)) return ''
    const before = data.captures.find((f: Row) => f.id === review.entry_capture_id)
    const prior = pair(data, inspection, exit, before)
    return `<details><summary>Earlier review · ${e(exit.captured_at)} · read only</summary>
      <p>These notes refer to earlier captures. They are outside the current checklist.</p>
      ${draft(t, prior, true)}${comparisonTable(data, prior, false)}</details>`
  }).join('')
  const stale = !current.current ? '<p><strong>Checklist changed.</strong> Sync the current findings before saving a review or completing the inspection.</p>' : ''
  if (inspection.kind !== 'move_out') {
    return `${stale}<h4>Captured findings</h4><p>${e(last.captured_at)} · ${e(last.source)}</p>
      ${JSON.parse(last.items).map((item: Row) => `<div class="inspection-finding"><h5>${location(item)}</h5><small>${e(item.key)}</small>${finding(data, last, item)}</div>`).join('')}${earlier}`
  }
  const edit = !!(manage && current.current)
  const table = comparisonTable(data, current, edit)
  return `<h4>Entry and exit comparison</h4>
    ${stale}${draft(t, current, !current.current)}
    ${edit ? form('inspection.propose', hidden('kind', 'work') + hidden('review', 'checklist') + hidden('captureId', last.id)
      + hidden('entryCaptureId', entry?.id ?? '') + hidden('reviewRevision', current.review?.revision ?? 0)
      + `<p>Open the originals and record what you see. Mark conflicting notes for a visit. Only checked notes go into the draft in Maintenance. Save again to update the same checklist.</p>
      ${table}<button type="submit">Save review and checklist</button>`, t.id, 'field', 'class="inspection-review"') : table}
    ${earlier}`
}
