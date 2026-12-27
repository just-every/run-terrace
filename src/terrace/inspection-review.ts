import { commit, guard, insist, one, sql, type Context, type Row } from './core'

export const observations = {
  unreviewed: 'Not reviewed',
  difference: 'Visible difference',
  unchanged: 'No difference seen',
  visit: 'Needs a visit',
  conflict: 'Conflicting notes',
}
type Status = keyof typeof observations
export type Observation = {
  key: string
  status: Status
  note: string
  include: ('entry' | 'exit' | 'note')[]
}
export type InspectionReview = {
  id: string
  capture_id: string
  entry_capture_id: string | null
  revision: number
  observations: Observation[]
}
export type Comparison = {
  key: string
  before?: Row
  after?: Row
  gap: string
  mismatch: boolean
  observation?: Observation
}

const views = (item: Row): Row[] => item.media.filter((m: Row) => /^(image|video)\//.test(m.media_type))

// These are facts about the sources. Only the operator can describe a visible change.
function comparisonGap(mismatch: boolean, datesReversed: boolean, before?: Row, after?: Row) {
  if (!before) return 'No entry finding'
  if (!after) return 'No exit finding'
  if (mismatch) return 'Same key, different room or asset'
  const a = views(before), b = views(after)
  if (!a.length && !b.length) return 'No original views'
  if (!a.length) return 'No entry view'
  if (!b.length) return 'No exit view'
  if (datesReversed) return 'Checklist dates out of order'
  if (a.some(left => b.some(right => left.captured_at > right.captured_at))) return 'Original dates out of order'
  const left = new Set(a.map(m => m.sha256)), right = new Set(b.map(m => m.sha256))
  if (left.size === right.size && [...left].every(hash => right.has(hash))) return 'Same originals on both sides'
  return ''
}

export function compareFindings(entry: Row | undefined, exit: Row, review?: InspectionReview): Comparison[] {
  const items = (capture?: Row) => new Map<string, Row>((JSON.parse(capture?.items ?? '[]') as Row[]).map(x => [x.key, x]))
  const a = items(entry), b = items(exit)
  const saved = new Map(review?.observations.map(x => [x.key, x]))
  const datesReversed = !!entry && entry.captured_at > exit.captured_at
  return [...new Set([...b.keys(), ...a.keys()])].map(key => {
    const before = a.get(key), after = b.get(key)
    const mismatch = !!(before && after && (before.room !== after.room || before.asset !== after.asset))
    return { key, before, after, mismatch, gap: comparisonGap(mismatch, datesReversed, before, after), observation: saved.get(key) }
  })
}

export const currentChecklist = (inspection: Row, capture: Row) =>
  inspection.state === 'completed' || capture.inspection_version + 1 === inspection.version

export function currentPair(inspection: Row, exit: Row, entryInspection?: Row | null, entry?: Row | null) {
  return currentChecklist(inspection, exit) && (!inspection.entry_id || !!(entry && entryInspection?.kind === 'move_in'
    && entry.inspection_id === inspection.entry_id && currentChecklist(entryInspection, entry)))
}

// A normal proposal always has a nonempty finding key. The empty key denotes one
// capture-wide work draft. Its reason stores selections, never copies of original notes.
export function splitInspectionProposals(rows: Row[]) {
  const inspectionProposals: Row[] = [], inspectionReviews: InspectionReview[] = []
  for (const row of rows) {
    if (row.item_key !== '') {
      inspectionProposals.push(row)
      continue
    }
    const { revision, observations } = JSON.parse(row.reason)
    inspectionReviews.push({ id: row.id, capture_id: row.capture_id, entry_capture_id: row.entry_capture_id, revision, observations })
  }
  return { inspectionProposals, inspectionReviews }
}

function readObservations(rows: Comparison[], p: Row): Observation[] {
  return rows.map(({ key, before, after, gap }) => {
    const status = p['review:' + key], value = p['note:' + key]
    const note = typeof value === 'string' ? value.replaceAll('\r\n', '\n').trim() : undefined
    insist(typeof status === 'string' && Object.hasOwn(observations, status) && note !== undefined && note.length <= 500,
      'review', 'Review each finding and keep each observation within 500 characters.')
    insist(!gap || (status !== 'difference' && status !== 'unchanged'), 'comparison', 'Check the room, asset and original dates. A visible comparison needs separate views in date order.')
    const include: Observation['include'] = []
    if (p['entry:' + key] === 'yes') {
      insist(before, 'review', 'There is no entry note for this item.')
      include.push('entry')
    }
    if (p['exit:' + key] === 'yes') {
      insist(after, 'review', 'There is no exit note for this item.')
      include.push('exit')
    }
    if (p['include:' + key] === 'yes') {
      insist(note, 'review', 'Write the observation you want to include or clear its checkbox.')
      include.push('note')
    }
    return { key, status: status as Status, note, include }
  })
}

// Both the checklist and a single work proposal must use the captures the operator saw.
export async function reviewGuards(c: Context, inspection: Row, exit: Row, entry: Row | null, entryId: unknown) {
  const entryInspection = entry ? await one(c, 'SELECT * FROM tt_inspections WHERE id=?', entry.inspection_id) : null
  const latest = await one(c, 'SELECT id FROM tt_inspection_captures WHERE inspection_id=? ORDER BY inspection_version DESC LIMIT 1', inspection.id)
  insist(inspection.kind === 'move_out' && latest?.id === exit.id && entryId === (entry?.id ?? '')
    && currentPair(inspection, exit, entryInspection, entry),
    'comparison_changed', 'The inspection or checklist changed. Reopen the comparison and check the latest findings.', 409)
  const unchanged = (r: Row, f: Row) => guard(c, `EXISTS(SELECT 1 FROM tt_inspections WHERE id=? AND version=?)
    AND (SELECT id FROM tt_inspection_captures WHERE inspection_id=? ORDER BY inspection_version DESC LIMIT 1)=?`,
    r.id, r.version, r.id, f.id)
  return [unchanged(inspection, exit), ...(entryInspection && entry ? [unchanged(entryInspection, entry)] : [])]
}

export async function saveInspectionReview(c: Context, inspection: Row, exit: Row, entry: Row | null, p: Row) {
  const guards = await reviewGuards(c, inspection, exit, entry, p.entryCaptureId)
  const notes = readObservations(compareFindings(entry ?? undefined, exit), p)
  const id = 'checklist:' + exit.id + ':' + (entry?.id ?? 'none')
  const existing = await one(c, 'SELECT reason FROM tt_inspection_proposals WHERE id=?', id)
  const previous = existing && JSON.parse(existing.reason)
  if (!previous && !notes.some(x => x.status !== 'unreviewed' || x.note || x.include.length)) {
    return { tenancyId: inspection.tenancy_id, notice: 'Select a note or record an observation to start a review.' }
  }
  const result = { id, tenancyId: inspection.tenancy_id }
  if (previous && JSON.stringify(previous.observations) === JSON.stringify(notes)) {
    return { ...result, revision: previous.revision, replayed: true, notice: 'This review is already saved.' }
  }
  insist(Number(p.reviewRevision) === (previous?.revision ?? 0), 'review_changed', 'This review changed. Reopen it before editing the checklist.', 409)
  const revision = Number(p.reviewRevision) + 1
  const reason = JSON.stringify({ revision, observations: notes })
  const write = existing
    ? sql(c, 'UPDATE tt_inspection_proposals SET reason=?,prepared_by=?,prepared_at=? WHERE id=? AND reason=?', reason, c.actor.id, c.now, id, existing.reason)
    : sql(c, `INSERT INTO tt_inspection_proposals(id,capture_id,entry_capture_id,item_key,kind,reason,prepared_by,prepared_at)
              VALUES(?,?,?,'','work',?,?,?) ON CONFLICT(id) DO NOTHING`, id, exit.id, entry?.id ?? null, reason, c.actor.id, c.now)
  // A concurrent identical save succeeds. A different edit rolls back instead of being overwritten.
  await commit(c, [
    ...guards, write,
    guard(c, 'EXISTS(SELECT 1 FROM tt_inspection_proposals WHERE id=? AND reason=?)', id, reason),
  ], 'inspection.propose', inspection.id)
  const count = notes.filter(x => x.include.length).length
  return { ...result, revision, notice: count
    ? `Review saved. Maintenance checklist draft has ${count} ${count === 1 ? 'item' : 'items'} for review.`
    : 'Review saved. No notes selected for the maintenance checklist.' }
}
