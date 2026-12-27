import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { installation, tenancyInput } from './api/harness.mjs'
import { upload } from './record-media.mjs'

// Small grayscale line drawings, generated locally from the visible marks.
function sketch(lines) {
  const number = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
  const chunk = (name, data) => {
    const bytes = Buffer.concat([Buffer.from(name), data])
    return Buffer.concat([number(data.length), bytes, number(crc32(bytes))])
  }
  const width = lines[0].length * 10, height = lines.length * 10
  const pixels = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    pixels[(width + 1) * y + x + 1] = lines[Math.floor(y / 10)][Math.floor(x / 10)] === '#' ? 35 : 250
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(width), number(height), Buffer.from([8, 0, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

export async function journey() {
  const h = await installation({ bufferedTransport: true })
  try {
    const t = await h.command('tenancy.create', { ...tenancyInput, address: 'Empty demonstration flat',
      ownerName: 'Sample desk', ownerEmail: 'desk@example.test', tenantName: 'Empty unit', tenantEmail: 'empty@example.test' })
    const shelf = { key: 'shelf', room: 'Study', asset: 'Shelf' }
    const rail = { key: 'rail', room: 'Utility', asset: 'Rail' }
    const panel = { key: 'panel', room: 'Hall', asset: 'Panel' }
    const originals = []
    async function inspect(month, rows, entryId) {
      const date = '2026-' + month
      const i = await h.command('inspection.create', { tenancyId: t.id, date: date + '-05', notes: 'Room walkthrough' })
      await h.command('inspection.configure', { inspectionId: i.id, version: 1, kind: entryId ? 'move_out' : 'move_in',
        entryId, checklist: rows.map(([item]) => item) })
      const items = []
      for (const [item, notes, drawing, condition = 'good'] of rows) {
        const bytes = sketch(drawing)
        const file = await upload(h, { kind: 'inspection', recordId: i.id, name: item.key + '.png',
          bytes, capturedAt: date + '-03', source: 'Diagram book' })
        originals.push({ id: file.id, bytes, date, side: entryId ? 'Exit' : 'Entry' })
        items.push({ key: item.key, notes, condition, reading: 'none', mediaIds: [file.id] })
      }
      const f = await h.command('inspection.capture', { inspectionId: i.id, version: 2, capturedAt: date + '-04',
        source: 'Checklist', clientId: randomUUID(), items })
      await h.command('inspection.complete', { inspectionId: i.id, version: 3, notes: 'Room walkthrough' })
      return { id: i.id, captureId: f.id }
    }
    const entry = await inspect('01', [
      [shelf, 'Three bins below', ['          ', '##########', ' ## ## ## ', '##########']],
      [rail, 'Two hooks', ['##########', '  #    #  ', '  ##   ## ']],
      [panel, 'Two upper marks', [' ##    ## ', '          ', '##########']],
    ])
    const exit = await inspect('03', [
      [panel, 'Sheet says both up. Tally says both down.', ['          ', ' ##       ', '          '], 'unknown'],
      [shelf, 'Two bins above', [' ##    ## ', '##########', '          ', '##########']],
    ], entry.id)

    const page = async tab => (await h.request('/app?tab=' + tab + '&tenancy=' + t.id)).text()
    const openItems = html => {
      const count = html.match(/\bdata-open-count>(\d+)</)
      assert.ok(count, 'show the open count for the current comparison')
      return Number(count[1])
    }
    const initial = await page('field')
    const before = openItems(initial)
    assert.equal(openItems(await page('work')), before, 'include the comparison before any notes are selected')
    const comparison = initial.split('<table class="inspection-comparison">')[1].split('</table>')[0]
    assert.match(comparison, /Utility · Rail[\s\S]*No exit finding/)
    assert.match(comparison, /Sheet says both up. Tally says both down./)
    const cells = comparison.match(/<td [^>]*>[\s\S]*?<\/td>/g)
    for (const { id, bytes, date, side } of originals) {
      const link = '/api/record-media/file?id=' + id
      const cell = cells.find(c => c.includes(link))
      assert.ok(cell?.includes(side + ' · ' + date + '-04'), 'linked to the right checklist capture')
      assert.ok(cell.includes('<time>' + date + '-03</time>'), 'original keeps its own date')
      assert.deepEqual(Buffer.from(await (await h.request(link)).arrayBuffer()), bytes)
    }
    const fields = { command: 'inspection.propose', kind: 'work', review: 'checklist', tab: 'field', tenancyId: t.id,
      captureId: exit.captureId, entryCaptureId: entry.captureId, reviewRevision: '0',
      'review:shelf': 'difference', 'note:shelf': 'Check the other shelf', 'exit:shelf': 'yes',
      'review:panel': 'conflict', 'note:panel': 'Check both marks', 'include:panel': 'yes',
      'review:rail': 'visit', 'note:rail': 'Get a second view' }
    const save = values => h.request('/app/command', { method: 'POST', form: new URLSearchParams(values) })
    assert.equal((await save({ ...fields, 'review:rail': 'difference' })).status, 400)
    assert.equal((await save(fields)).status, 303)
    const edit = { ...fields, reviewRevision: '1', 'note:panel': 'Recheck the whole panel' }
    assert.equal((await save(edit)).status, 303)
    assert.equal((await save(edit)).status, 303)
    assert.equal((await save(fields)).status, 409)
    await h.restart()
    const work = (await h.state(t.id)).work
    assert.equal(work.inspectionReviews.length, 1)
    assert.equal(work.inspectionReviews[0].revision, 2)
    assert.equal(work.inspectionReviews[0].observations.find(x => x.key === 'panel').status, 'conflict')
    assert.equal(work.jobs.length, 0)
    const reopened = await page('field')
    assert.match(reopened, /Get a second view/)
    const overview = await page('work')
    const after = openItems(overview)
    assert.equal(after, openItems(reopened))
    assert.ok(after < before, 'the reviewed shelf leaves the open count')
    const drafts = overview.split('<aside class="inspection-draft">').slice(1)
    assert.equal(drafts.length, 1)
    const draft = drafts[0].split('</aside>')[0]
    assert.match(draft, /Recheck the whole panel/)
    assert.match(draft, /Two bins above/)
    assert.doesNotMatch(draft, /Get a second view|Check both marks|Three bins below|Check the other shelf/)
  } finally { await h.close() }
}
