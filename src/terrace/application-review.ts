import { all, allow, date, id, insist, one, sha256, text, type Context, type Row } from './core'
import { applicationRecord } from './applications'
import { applicationDecisionReview, currentApplicationDecision, saveApplicationDecision, saveApplicationReviews } from './application-decision-records'

/** Staff-supplied facts only. Document text and applicant prose are never interpreted. */
export function applicationReviewer(c: Context) {
 allow(c, 'application.read')
 insist(!c.actor.credential && (c.actor.role === 'owner' || c.actor.staff?.role === 'portfolio_manager'), 'forbidden', 'Use an authorized owner or portfolio-manager sign-in.', 403)
}
function amount(value: unknown, label: string) {
 const s = String(value ?? '').trim()
 insist(/^\d{1,10}(\.\d{1,2})?$/.test(s), 'invalid_money', `${label} must use exact cents, without rounding.`)
 const [whole, fraction = ''] = s.split('.')
 const n = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
 insist(Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000_000, 'invalid_money', `${label} is outside the supported exact-cent range.`)
 return n
}
async function submittedOriginals(c: Context, adult: Row, revision: Row) {
 const files: Row[] = JSON.parse(revision.files), originals = []
 for (const f of files) {
  const current = await one(c, 'SELECT id,name,purpose,sha256,bytes FROM tt_application_files WHERE id=? AND adult_id=?', f.id, adult.id)
  insist(current && current.sha256 === f.sha256 && await sha256(new Uint8Array(current.bytes)) === f.sha256, 'stale_source', 'An original is unavailable or changed. Reload and obtain current evidence.', 409)
  originals.push({id: current.id, name: current.name, purpose: current.purpose, sha256: current.sha256})
 }
 return originals
}

export async function applicationReview(c: Context, p: Row) {
 applicationReviewer(c)
 insist(c.session, 'forbidden', 'Use a current staff sign-in.', 403)
 const multiple = text(p.multiple, 'Monthly income multiple', 16)
 insist(/^\d{1,3}(\.\d{1,6})?$/.test(multiple), 'invalid_criterion', 'Supply one positive income multiple with at most six decimal places.')
 const [whole, fraction = ''] = multiple.split('.'), denominator = 10n ** BigInt(fraction.length), numerator = BigInt(whole + fraction)
 insist(numerator > 0n, 'invalid_criterion', 'The income multiple must be positive.')
 const criterionReference = text(p.criterionReference, 'Previously disclosed criterion reference', 1000)
 insist(p.disclosed === 'PREVIOUSLY DISCLOSED', 'disclosure_required', 'Confirm this exact multiple was disclosed before submission.', 409)
 const rows: Row[] = []
 const slots = Object.keys(p).some(k => k.startsWith('second') && p[k] !== '') ? ['first', 'second'] : ['first']
 for (const slot of slots) {
  const app = await applicationRecord(c, p[slot + 'ApplicationId'])
  const adult = await one(c, 'SELECT * FROM tt_application_adults WHERE id=? AND application_id=?', text(p[slot + 'AdultId'], 'Applicant', 100), app.id)
  insist(adult && !adult.revoked_at, 'not_found', 'Submitted source not available.', 404)
  insist(adult.state === 'submitted' && adult.version === Number(p[slot + 'Version']), 'stale_source', 'Reload and select the current submitted revision before recomputing.', 409)
  const revision = await one(c, "SELECT * FROM tt_application_revisions WHERE adult_id=? AND version=? AND state='submitted'", adult.id, adult.version)
  insist(revision, 'stale_source', 'The submitted revision is unavailable.', 409)
  const disclosureHash = await sha256(new TextEncoder().encode(app.disclosures)), answers = JSON.parse(revision.answers)
  insist(p[slot + 'DisclosureHash'] === disclosureHash && answers.disclosureConsent?.hash === disclosureHash, 'stale_source', 'The acknowledged disclosure source changed. Reload before reviewing.', 409)
  const disclosure = JSON.parse(app.disclosures).find((d: Row) => d.packId === p[slot + 'DisclosurePackId'])
  insist(disclosure, 'disclosure_required', 'Select an acknowledged disclosure source for each applicant.', 409)
  const originals = await submittedOriginals(c, adult, revision)
  const rentCents = amount(p[slot + 'Rent'], 'Monthly rent')
  insist(rentCents > 0, 'invalid_money', 'Monthly rent must be positive.')
  const income = String(p[slot + 'Income'] ?? '').trim(), incomeCents = income ? amount(income, 'Verified monthly income') : null
  const evidence = originals.find(f => f.id === p[slot + 'FileId'] && ['income', 'requested'].includes(f.purpose))
  if (p[slot + 'FileId']) insist(evidence && evidence.sha256 === p[slot + 'FileHash'], 'stale_source', 'Select the current submitted income original and its exact hash.', 409)
  const state = String(p[slot + 'EvidenceState'] ?? 'missing')
  insist(['verified', 'unverified', 'contested', 'missing'].includes(state), 'invalid_evidence', 'Choose the income evidence state.')
  const verification = { assertion: String(p[slot + 'Verification'] ?? '').trim(), on: String(p[slot + 'VerifiedOn'] ?? '').trim(), reference: String(p[slot + 'VerificationReference'] ?? '').trim(), actor: c.actor.id, name: c.actor.displayName }
  insist(verification.assertion.length <= 200 && verification.reference.length <= 1000, 'invalid_evidence', 'Verification details are too long.')
  if (verification.on) insist(date(verification.on) <= c.now.slice(0, 10), 'invalid_date', 'Verification cannot be future-dated.')
  const holds = []
  if (!evidence) holds.push('Missing submitted income original')
  if (incomeCents === null) holds.push('Missing staff-entered monthly income')
  if (state !== 'verified') holds.push(state === 'contested' ? 'Contested evidence: authorized human review required' : 'Income evidence is not verified')
  if (verification.assertion !== 'I VERIFIED INCOME' || !verification.on || !verification.reference) holds.push('Staff verification assertion, date and reference required')
  const requiredNumerator = BigInt(rentCents) * numerator, minimumIncomeCents = Number((requiredNumerator + denominator - 1n) / denominator)
  const result = holds.length ? 'held' : BigInt(incomeCents!) * denominator >= requiredNumerator ? 'meets_criterion' : 'below_criterion'
  rows.push({applicationId: app.id, adultId: adult.id, name: adult.name, version: adult.version, submittedAt: adult.submitted_at, currency: 'USD', rentCents, incomeCents, minimumIncomeCents, requiredNumerator: String(requiredNumerator), denominator: String(denominator), result, holds, evidenceState: state, verification, disclosure: {...disclosure, hash: disclosureHash, acknowledgedAt: answers.disclosureConsent.at}, originals, incomeFileId: evidence?.id ?? null})
 }
 insist(rows.length === 1 || rows[0].adultId !== rows[1].adultId, 'distinct_applicants', 'Select two different submitted applicants.')
 const reviews = rows.map(r => ({
  adultId:r.adultId, version:r.version, reviewId:id(),
  evidence:r.result === 'held' ? null : JSON.stringify({
   multiple, criterionReference, result:r.result, rentCents:r.rentCents, incomeCents:r.incomeCents,
   minimumIncomeCents:r.minimumIncomeCents, requiredNumerator:r.requiredNumerator, denominator:r.denominator,
   verification:r.verification, disclosureHash:r.disclosure.hash, disclosurePackId:r.disclosure.packId,
   fileId:r.incomeFileId, files:r.originals.map((f: Row) => ({id:f.id,sha256:f.sha256})),
  }),
 }))
 const reviewIds = await saveApplicationReviews(c, reviews)
 for (const [i, row] of rows.entries()) row.reviewId = reviewIds[i]
 return {multiple, criterionReference, computedAt: c.now, rows, notice: 'Income criterion calculated. A manager records each applicant decision separately.'}
}

export async function applicationDecision(c: Context, p: Row) {
 applicationReviewer(c)
 insist(c.session, 'forbidden', 'Use a current staff sign-in.', 403)
 const app = await applicationRecord(c, p.applicationId, 'application.decide')
 const adult = await one(c, 'SELECT * FROM tt_application_adults WHERE id=? AND application_id=?', text(p.adultId, 'Applicant', 100), app.id)
 insist(adult && !adult.revoked_at, 'not_found', 'Applicant not found.', 404)
 const outcome = p.outcome
 insist(outcome === 'approved' || outcome === 'declined', 'invalid_outcome', 'Choose approve or decline.')
 insist(p.consent === 'RECORD DECISION', 'consent_required', 'Confirm that you want to record and share this decision.', 409)
 insist(!await currentApplicationDecision(c, adult.id, adult.version), 'already_decided', 'A decision is already recorded for this revision.', 409)
 const reviewId = text(p.reviewId, 'Income review', 100), review = await applicationDecisionReview(c, adult.id)
 insist(adult.state === 'submitted' && review && review.version === adult.version && review.id === reviewId &&
  review.actor === c.actor.id && review.session_hash === c.session.hash,
  'stale_review', 'Recompute the income review for this applicant in your current session before deciding.', 409)
 insist(review.evidence, 'review_held', 'Resolve the evidence hold and verify income before deciding.', 409)
 const evidence = JSON.parse(review.evidence)
 const revision = await one(c, "SELECT * FROM tt_application_revisions WHERE adult_id=? AND version=? AND state='submitted'", adult.id, adult.version)
 const disclosureHash = await sha256(new TextEncoder().encode(app.disclosures))
 insist(revision && evidence.disclosureHash === disclosureHash && JSON.parse(revision.answers).disclosureConsent?.hash === disclosureHash,
  'stale_source', 'The submitted disclosure source changed. Recompute the income review before deciding.', 409)
 const originals = await submittedOriginals(c, adult, revision)
 insist(JSON.stringify(originals.map(f => ({id:f.id,sha256:f.sha256}))) === JSON.stringify(evidence.files),
  'stale_source', 'Submitted originals changed. Recompute the income review before deciding.', 409)
 c.source = null
 await saveApplicationDecision(c, app, adult, revision, review, outcome)
 return {outcome, decidedAt:c.now, tab:'applications', notice:'Decision recorded and visible in this applicant’s portal.'}
}

export async function applicationReviewChoices(c: Context) {
 applicationReviewer(c)
 const apps = await all(c, 'SELECT * FROM tt_applications ORDER BY created_at,id'), choices = []
 for (const app of apps) {
  // Use the existing source door; filter the list without disclosing other portfolios.
  if (c.actor.role !== 'owner' && !c.actor.staff?.all && !c.actor.staff?.portfolios.includes(app.portfolio_id)) continue
  const adults = await all(c, "SELECT id,name,version,answers FROM tt_application_adults WHERE application_id=? AND state='submitted' AND revoked_at IS NULL ORDER BY rowid", app.id)
  const disclosures = JSON.parse(app.disclosures), disclosureHash = await sha256(new TextEncoder().encode(app.disclosures))
  for (const adult of adults) choices.push({...adult, applicationId: app.id, disclosures, disclosureHash, files: await all(c, 'SELECT id,name,purpose,sha256 FROM tt_application_files WHERE adult_id=? ORDER BY at,id', adult.id)})
 }
 return choices
}
