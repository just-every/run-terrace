import { escape as e, type Row } from './core'
import { usDate } from './format'
import { form, hidden } from './view'
import { compareFindings, currentPair, observations, type Comparison, type InspectionReview } from './inspection-review'

const location = (item: Row) => e(item.room) + ' · ' + e(item.asset)
const findingLabel = (row: Comparison) => row.mismatch
  ? `Entry · ${location(row.before!)} / Exit · ${location(row.after!)}`
  : location(row.after ?? row.before!)
const fieldUrl = (t: Row) => '/app?tab=field&amp;tenancy=' + e(t.id)
const reviewChoice = (row: Comparison) => row.observation?.status ?? 'unreviewed'
const unknownCondition = (row: Comparison) => row.before?.condition === 'unknown' || row.after?.condition === 'unknown'
const needsVisit = (row: Comparison, status: string = reviewChoice(row)) =>
  !!row.gap || status === 'visit' || status === 'conflict' || unknownCondition(row)

// A gap or unknown condition can flag an item before anyone reviews it.
function reviewCounts(rows: Comparison[]) {
  const visits = rows.filter(row => needsVisit(row)).length
  const unreviewed = rows.filter(row => reviewChoice(row) === 'unreviewed')
  const pending = unreviewed.filter(row => !needsVisit(row)).length
  return { open: visits + pending, visits, pending, unreviewed: unreviewed.length }
}

function reviewProgress(rows: Comparison[], edit: boolean) {
  const { open, visits, pending, unreviewed } = reviewCounts(rows)
  return `<div class="inspection-progress" role="status" aria-atomic="true">
    <strong><span data-open-count>${open}</span> of ${rows.length} ${rows.length === 1 ? 'item' : 'items'} open</strong>
    <span><b data-visit-count>${visits}</b> flagged for a visit</span>
    <span><b data-pending-count>${pending}</b> unreviewed without a visit flag</span>
    <span><b data-reviewed-count>${rows.length - open}</b> reviewed with no visit flagged</span>
    <small data-overlap${unreviewed === pending ? ' hidden' : ''}>
      <span data-unreviewed-count>${unreviewed}</span> not reviewed in total, including
      <span data-overlap-count>${unreviewed - pending}</span> already flagged for a visit.
    </small>
    ${edit ? '<small data-unsaved-review hidden><strong>Unsaved changes.</strong> Save the review to keep your choices and notes.</small>' : ''}
  </div>`
}

function reviewFlags(row: Comparison) {
  const unreviewed = reviewChoice(row) === 'unreviewed'
  const visit = needsVisit(row)
  return `<span class="pill pending" data-visit-flag${visit ? '' : ' hidden'}>Needs a visit</span>
    <span class="pill" data-unreviewed-flag${unreviewed ? '' : ' hidden'}>Not reviewed</span>
    <span class="pill closed" data-reviewed-flag${visit || unreviewed ? ' hidden' : ''}>Reviewed</span>`
}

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
const pairId = ({ exit, entry }: Pair) => `${e(exit.id)}-${e(entry?.id ?? 'none')}`
const captureLabel = (capture: Row) => e(capture.captured_at) + ' · ' + e(capture.source)
const pairSources = ({ exit, entry }: Pair) =>
  `${entry ? 'Entry captured ' + captureLabel(entry) + '<br>' : ''}Exit captured ${captureLabel(exit)}`
const comparisonUrl = (t: Row, comparison: Pair) => `${fieldUrl(t)}#comparison-${pairId(comparison)}`
const rowId = (comparison: Pair, index: number) => `finding-${pairId(comparison)}-${index}`

function originals(item: Row, data: Row) {
  return item.media.map((m: Row) => {
    const source = data.inspectionMedia.find((v: Row) => v.id === m.id)
    const url = '/api/record-media/file?id=' + e(encodeURIComponent(m.id))
    const preview = m.media_type.startsWith('image/')
      ? `<img loading="lazy" alt="${location(item)} · ${e(m.name)}" src="${url}"><small>Scaled to fit. Use the filename to download the original and check fine details at the same scale.</small>`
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

function finding(data: Row, capture: Row, item: Row, originalsFirst = false) {
  const responses = (data.acknowledgements as Row[]).filter(r => r.capture_id === capture.id && r.item_key === item.key)
  const notes = `<p class="preserve-lines">${e(item.notes)}</p><small>Reading: ${e(item.reading)}</small>`
  const media = originals(item, data)
  return `<strong>${e(item.condition)}</strong>${originalsFirst ? media + notes : notes + media}
    ${responses.map(a => `<p><strong>Resident’s record · ${e(a.outcome)}</strong><br>${e(a.note)}<br>Source: ${e(a.source)}</p>`).join('')}`
}

function check(name: string, label: string, checked?: boolean) {
  return `<label class="include-note"><input type="checkbox" name="${e(name)}" value="yes"${checked ? ' checked' : ''}>${label}</label>`
}

function sourceCell(data: Row, row: Comparison, side: 'entry' | 'exit', capture: Row | undefined, edit: boolean) {
  const item = side === 'entry' ? row.before : row.after
  if (!item || !capture) return `No ${side} finding recorded`
  // Put originals above variable-length notes so both views can stay on screen together.
  return (row.mismatch ? `<p><strong>${location(item)}</strong></p>` : '') + finding(data, capture, item, true)
    + (edit ? check(side + ':' + row.key, 'Include ' + side + ' note', row.observation?.include.includes(side)) : '')
}

function reviewCell(row: Comparison, edit: boolean, earlier: boolean) {
  const { key, gap, observation } = row
  const state = reviewChoice(row)
  const options = Object.entries(observations)
    .filter(([value]) => !gap || (value !== 'difference' && value !== 'unchanged'))
    .map(([value, label]) => `<option value="${value}"${needsVisit(row, value) ? ' data-visit' : ''}${value === state ? ' selected' : ''}>${label}</option>`).join('')
  return `${unknownCondition(row) ? '<small>An unknown condition still needs a visit after review.</small>' : ''}
    ${edit && !gap && !unknownCondition(row) ? `<small data-view-check${state === 'unreviewed' ? '' : ' hidden'}>Different sides or unclear views? Choose <strong>Needs a visit</strong>.</small>` : ''}
    ${edit ? `<label>Your review<select name="review:${e(key)}">${options}</select></label>
    <label>Observation or next check<textarea name="note:${e(key)}" maxlength="500" rows="2">${e(observation?.note)}</textarea></label>
    ${check('include:' + key, 'Include my observation', observation?.include.includes('note'))}`
    : `<p>${observations[state]}</p><p class="preserve-lines">${earlier && observation?.note ? '<strong>Earlier observation</strong><br>' : ''}${e(observation?.note)}</p>`}`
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
    return [`<li><a href="${fieldUrl(t)}#${rowId(comparison, index)}">${earlier ? 'Earlier checklist · ' : ''}${findingLabel(row)}</a>
      · ${observations[observation.status]}${needsVisit(row) && observation.status !== 'visit' ? ' · Needs a visit' : ''}
      ${row.gap ? `<small>${e(row.gap)}</small>` : ''}
      ${unknownCondition(row) ? '<small>Condition recorded as unknown</small>' : ''}${notes}</li>`]
  })
  if (!selected.length) return ''
  return `<aside class="inspection-draft"><h4>${earlier ? 'Earlier checklist · read only' : 'Maintenance checklist draft'}</h4>
    <p>${pairSources(comparison)}<br>Saved revision ${review?.revision}</p>
    <p>Items with selected notes · ${selected.length} of ${rows.length}.
      <a href="${comparisonUrl(t, comparison)}">Check all reviews and visit flags</a></p>
    <ol>${selected.join('')}</ol><small>For review only. Open an item to check its sources. No work has been created.</small></aside>`
}

export function workComparisons(t: Row, data: Row) {
  const current = (data.inspections as Row[]).flatMap(inspection => {
    if (inspection.kind !== 'move_out') return []
    const exit = lastCapture(data, inspection.id)
    if (!exit) return []
    const comparison = latestComparison(data, inspection, exit)
    return comparison.current ? [{ inspection, comparison }] : []
  })
  if (!current.length) return { overview: '<p>No current room comparisons.</p>', drafts: '' }

  // A key identifies one item within a comparison. Other exits can reuse the same keys.
  const rows = current.flatMap(({ comparison }) => comparison.rows)
  const groups = current.map(({ inspection, comparison }) => {
    const { exit } = comparison
    const { open, visits } = reviewCounts(comparison.rows)
    return `<li><a href="${comparisonUrl(t, comparison)}">
      <span>Exit ${e(usDate(inspection.inspection_date))} · ${e(exit.source)}</span>
      <strong>${open} of ${comparison.rows.length} open</strong>
      ${exit.captured_at === inspection.inspection_date ? '' : `<small>Exit captured ${e(exit.captured_at)}</small>`}
      ${open ? `<small class="visit-flags">${visits} ${visits === 1 ? 'visit flag' : 'visit flags'}</small>` : ''}
    </a></li>`
  }).join('')
  const overview = `<article class="card inspection-overview">
    <h3>Current room comparisons</h3>
    ${reviewProgress(rows, false)}
    <ul>${groups}</ul>
    <small>Each item counts once per comparison. Counts use current findings and saved reviews, even when no notes are selected.</small>
  </article>`
  return { overview, drafts: current.map(({ comparison }) => draft(t, comparison)).join('') }
}

function comparisonTable(data: Row, comparison: Pair, edit: boolean, active: Pair | undefined) {
  const { entry, exit, rows, review } = comparison
  const gaps = rows.filter(row => row.gap).length
  // Both saved links can land below the history summary.
  const earlier = comparison !== active
  const context = earlier
    ? `<strong>Earlier comparison (read only).</strong> Excluded from the current open count.
      ${active ? `<a href="#comparison-${pairId(active)}">View current comparison</a>` : 'No current comparison for this exit.'}`
    : '<strong>Current comparison</strong>'
  const source = (label: string, capture?: Row) => {
    if (!capture) return { heading: '<p>No entry inspection selected</p>', detail: '' }
    const inspection = data.inspections.find((i: Row) => i.id === capture.inspection_id)
    const date = e(inspection.inspection_date)
    return {
      heading: `<p><strong>${label} inspection · ${date}</strong><small>Checklist captured ${captureLabel(capture)}</small></p>`,
      detail: `<small>${e(capture.source)} · Inspection <time>${date}</time></small>`,
    }
  }
  const left = source('Entry', entry), right = source('Exit', exit)
  return `<div class="inspection-sources" id="comparison-${pairId(comparison)}">
      <p class="inspection-context">${context}</p>${left.heading}${right.heading}</div>
    <small>Item, file and date checks · ${rows.length - gaps} without gaps · ${gaps} with gaps</small>
    <p>Two dated files can show different sides. Open both originals and check that the same side and area are clear before recording a difference or no difference.
      ${edit ? 'Choose <strong>Needs a visit</strong> for different sides or unclear views and <strong>Conflicting notes</strong> for accounts that disagree.' : ''}</p>
    ${review && !rows.some(row => row.observation?.include.length) ? `<p>Saved revision ${review.revision} · No notes selected for the maintenance checklist.</p>` : ''}
    ${reviewProgress(rows, edit)}
    <div class="table-scroll"><table class="inspection-comparison"><thead><tr>
      <th scope="col">Room / asset</th><th scope="col">Entry</th>
      <th scope="col">Exit</th><th scope="col">Review</th>
    </tr></thead><tbody>${rows.map((row, index) => {
      return `<tr id="${rowId(comparison, index)}">
        <th scope="row">${findingLabel(row)}<small>${e(row.key)}</small>
          <small class="inspection-context">${context}</small>
          ${reviewFlags(row)}
          ${row.gap ? `<p>${e(row.gap)}</p>` : ''}
          ${!row.mismatch && row.before && row.after && row.before.notes !== row.after.notes ? '<small>Notes differ</small>' : ''}</th>
        <td data-label="Entry${entry ? ' · ' + e(entry.captured_at) + ' (checklist)' : ''}">${left.detail}${sourceCell(data, row, 'entry', entry, edit)}</td>
        <td data-label="Exit · ${e(exit.captured_at)} (checklist)">${right.detail}${sourceCell(data, row, 'exit', exit, edit)}</td>
        <td data-label="Review">${reviewCell(row, edit, earlier)}</td></tr>`
    }).join('')}</tbody></table></div>`
}

export function inspectionComparison(t: Row, data: Row, inspection: Row, current: Pair, manage: boolean) {
  const { exit: last, entry } = current
  // Older captures can pass the completed inspection check. Only the latest pair can be in the overview.
  const active = inspection.kind === 'move_out' && current.current ? current : undefined
  const earlier = (data.inspectionReviews as InspectionReview[]).map(review => {
    const exit = data.captures.find((f: Row) => f.id === review.capture_id && f.inspection_id === inspection.id)
    if (!exit || (inspection.kind === 'move_out' && review === current.review)) return ''
    const before = data.captures.find((f: Row) => f.id === review.entry_capture_id)
    const prior = pair(data, inspection, exit, before)
    return `<details><summary><span>Earlier review · read only<small>${pairSources(prior)}</small></span></summary>
      <p>These notes refer to earlier captures. They are outside the current checklist.</p>
      ${draft(t, prior, true)}${comparisonTable(data, prior, false, active)}</details>`
  }).join('')
  const stale = !current.current ? '<p><strong>Checklist changed.</strong> Sync the current findings before saving a review or completing the inspection.</p>' : ''
  if (inspection.kind !== 'move_out') {
    return `${stale}<h4>Captured findings</h4><p>${e(last.captured_at)} · ${e(last.source)}</p>
      ${JSON.parse(last.items).map((item: Row) => `<div class="inspection-finding"><h5>${location(item)}</h5><small>${e(item.key)}</small>${finding(data, last, item)}</div>`).join('')}${earlier}`
  }
  const edit = !!(manage && current.current)
  const table = comparisonTable(data, current, edit, active)
  return `<h4>Entry and exit comparison</h4>
    ${stale}${draft(t, current, !current.current)}
    ${edit ? form('inspection.propose', hidden('kind', 'work') + hidden('review', 'checklist') + hidden('captureId', last.id)
      + hidden('entryCaptureId', entry?.id ?? '') + hidden('reviewRevision', current.review?.revision ?? 0)
      + `${table}<p>Counts follow your choices. Save to keep your review and observations. Only checked notes go to the draft in Maintenance.</p>
      <button type="submit">Save review and checklist</button>`, t.id, 'field', 'class="inspection-review"') : table}
    ${earlier}`
}
